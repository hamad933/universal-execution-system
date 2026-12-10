#pragma once
#include <memory>

// This owner only normalizes an exact, freshly issued CEP clipboard write.
// No arbitrary clipboard reading is exposed through the platform protocol.
namespace cep_clipboard {
static bool readBytes(UINT format,std::string& out){
 HANDLE h=GetClipboardData(format);if(!h)return false;
 SIZE_T size=GlobalSize(h);if(!size)return false;
 const char* p=(const char*)GlobalLock(h);if(!p)return false;
 try{out.assign(p,size);}catch(...){GlobalUnlock(h);throw;}
 GlobalUnlock(h);return true;
}
static HGLOBAL allocBytes(const std::string& bytes){
 HGLOBAL h=GlobalAlloc(GMEM_MOVEABLE,bytes.size());if(!h)return nullptr;
 void* p=GlobalLock(h);if(!p){GlobalFree(h);return nullptr;}
 memcpy(p,bytes.data(),bytes.size());GlobalUnlock(h);return h;
}
static std::string cString(const std::string& s){return s.substr(0,s.find('\0'));}
static bool webCustom(const std::wstring& name){
 const std::wstring prefix=L"Web Custom Format";
 return name.rfind(prefix,0)==0&&name.size()>prefix.size()&&name.find_first_not_of(L"0123456789",prefix.size())==std::wstring::npos;
}
// CF_HTML offsets are UTF-8 byte indexes, NOT UTF-16 character indexes.
// Only the header's source line is removed. Authored HTML and links are opaque.
static bool stripHeader(std::string& html,bool& changed){
 changed=false;html=cString(html);
 auto headerEnd=html.find('<');if(headerEnd==std::string::npos)return false;
 auto start=html.find("SourceURL:");if(start==std::string::npos||start>=headerEnd)return true;
 if(start&&html[start-1]!='\n')return false;
 auto end=html.find('\n',start);if(end==std::string::npos||end>=headerEnd)return false;end++;
 auto source=html.substr(start+10,end-start-10);
 if(source.rfind("http://127.0.0.1:",0)!=0&&source.rfind("http://localhost:",0)!=0)return false;
 if(html.find("SourceURL:",end)<headerEnd)return false;
 const size_t delta=end-start;
 size_t values[4]{};size_t index=0;
 for(auto key:{"StartHTML:","EndHTML:","StartFragment:","EndFragment:","StartSelection:","EndSelection:"}){
   const bool optional=index>=4;auto p=html.find(key);
   if(p==std::string::npos||p>=headerEnd){if(optional){index++;continue;}return false;}
   p+=strlen(key);auto q=p;while(q<headerEnd&&html[q]>='0'&&html[q]<='9')q++;
   if(q==p||q-p>10)return false;
   auto value=std::stoull(html.substr(p,q-p));if(value<headerEnd||value>html.size())return false;
   if(!optional)values[index]=static_cast<size_t>(value);
   auto digits=std::to_string(value-delta);if(digits.size()>q-p)return false;
   html.replace(p,q-p,std::string(q-p-digits.size(),'0')+digits);index++;
 }
 if(values[0]!=headerEnd||values[0]>values[2]||values[2]>values[3]||values[3]>values[1])return false;
 html.erase(start,delta);html.push_back('\0');changed=true;return true;
}
struct Buffer {
 UINT format;bool privateOrigin;HGLOBAL original=nullptr,replacement=nullptr;
 Buffer(UINT f,bool p):format(f),privateOrigin(p){}
 ~Buffer(){if(original)GlobalFree(original);if(replacement)GlobalFree(replacement);}
 Buffer(const Buffer&)=delete;Buffer& operator=(const Buffer&)=delete;
};
static std::string normalize(const std::wstring& witness){
 const auto token=narrow(witness);
 if(token.size()!=36||token.find_first_not_of("0123456789abcdef-")!=std::string::npos)return "CLIPBOARD_WITNESS_INVALID";
 const UINT rich=RegisterClipboardFormatW(L"HTML Format"),mapFormat=RegisterClipboardFormatW(L"Web Custom Format Map");
 if(!rich||!mapFormat)return "CLIPBOARD_FORMAT_UNAVAILABLE";
 HWND owner=CreateWindowExW(0,L"STATIC",L"CEP clipboard metadata",0,0,0,0,0,HWND_MESSAGE,nullptr,GetModuleHandle(nullptr),nullptr);
 if(!owner)return "CLIPBOARD_NATIVE_OWNER_UNAVAILABLE";
 struct Scope{HWND hwnd;bool open=false;~Scope(){if(open)CloseClipboard();DestroyWindow(hwnd);}} scope{owner};
 for(int i=0;i<4&&!scope.open;i++){scope.open=OpenClipboard(owner)!=0;if(!scope.open)Sleep(5);}
 if(!scope.open)return "CLIPBOARD_NATIVE_BUSY";
 try{
  std::string mapping,html;
  if(!readBytes(mapFormat,mapping)||!readBytes(rich,html))return "CLIPBOARD_NATIVE_WITNESS_NOT_PRESENT";
  auto mapText=cString(mapping);
  const std::string key="\"application/x-cep-clipboard-write-witness\":\"";
  auto marker=mapText.find(key);
  if(marker==std::string::npos)return "CLIPBOARD_NATIVE_WITNESS_NOT_PRESENT";
  auto first=marker+key.size(),last=mapText.find('"',first);
  if(last==std::string::npos||mapText.find(key,last)!=std::string::npos)return "CLIPBOARD_NATIVE_WITNESS_INVALID";
  auto witnessName=widen(mapText.substr(first,last-first));
  if(!webCustom(witnessName))return "CLIPBOARD_NATIVE_WITNESS_INVALID";
  std::string actual;
  if(!readBytes(RegisterClipboardFormatW(witnessName.c_str()),actual)||actual!=token)return "CLIPBOARD_NATIVE_WITNESS_CHANGED";
  bool changed=false;std::string normalized=html;
  if(!stripHeader(normalized,changed))return "CLIPBOARD_NATIVE_HEADER_UNSUPPORTED";
  const UINT sourceToken=RegisterClipboardFormatW(L"Chromium internal source RFH token"),sourceUrl=RegisterClipboardFormatW(L"Chromium internal source URL");
  const bool privateMetadata=IsClipboardFormatAvailable(sourceToken)||IsClipboardFormatAvailable(sourceUrl);
  if(!changed&&!privateMetadata)return "ALREADY_SOURCE_FREE";
  if(!changed)normalized=html;
  // Win32 takes ownership of successful SetClipboardData handles. Stage all
  // required data and rollback buffers before EmptyClipboard. Never claim
  // Chromium's private origin/frame authority for the normalized item.
  std::vector<std::unique_ptr<Buffer>> buffers;bool unicode=false;UINT format=0;
  for(;;){
   SetLastError(ERROR_SUCCESS);format=EnumClipboardFormats(format);
   if(!format){if(GetLastError()!=ERROR_SUCCESS)return "CLIPBOARD_NATIVE_ENUMERATION_FAILED";break;}
   if(format==CF_TEXT||format==CF_OEMTEXT)continue; // synthesized from Unicode
   wchar_t name[256]{};GetClipboardFormatNameW(format,name,256);std::wstring label(name);
   const bool privateOrigin=format==sourceToken||format==sourceUrl;
   // Chromium may attach Windows privacy policy flags. Preserve their exact
   // bytes so rewriting clipboard metadata cannot enable history or syncing.
   const bool privacyPolicy=label==L"CanIncludeInClipboardHistory"||label==L"CanUploadToCloudClipboard";
   if(!privateOrigin&&!privacyPolicy&&format!=CF_UNICODETEXT&&format!=CF_LOCALE&&format!=rich&&format!=mapFormat&&!webCustom(label))return "CLIPBOARD_NATIVE_FORMAT_UNSUPPORTED";
   std::string bytes;
   if(format==rich)bytes=html;else if(format==mapFormat)bytes=mapping;else if(!readBytes(format,bytes))return "CLIPBOARD_NATIVE_STAGE_FAILED";
   auto item=std::make_unique<Buffer>(format,privateOrigin);
   item->original=allocBytes(bytes);
   if(!privateOrigin)item->replacement=allocBytes(format==rich?normalized:bytes);
   if(!item->original||(!privateOrigin&&!item->replacement))return "CLIPBOARD_NATIVE_STAGE_FAILED";
   if(format==CF_UNICODETEXT)unicode=true;
   buffers.push_back(std::move(item));
  }
  if(!unicode)return "CLIPBOARD_NATIVE_ENUMERATION_FAILED";
  if(!EmptyClipboard())return "CLIPBOARD_NATIVE_REPLACE_FAILED";
  bool ok=true;for(auto& b:buffers){if(b->privateOrigin)continue;if(!SetClipboardData(b->format,b->replacement)){ok=false;break;}b->replacement=nullptr;}
  if(ok)return "SOURCE_URL_REMOVED";
  bool restored=EmptyClipboard()!=0;
  if(restored)for(auto& b:buffers){if(!SetClipboardData(b->format,b->original)){restored=false;continue;}b->original=nullptr;}
  return restored?"CLIPBOARD_NATIVE_RESTORED":"CLIPBOARD_NATIVE_RESTORE_UNCONFIRMED";
 }catch(...){return "CLIPBOARD_NATIVE_STAGE_FAILED";}
}
}
