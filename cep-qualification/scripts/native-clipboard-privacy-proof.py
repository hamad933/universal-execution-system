"""Actual Win32 clipboard checks, on an isolated Windows runner only."""
import ctypes as c, ctypes.wintypes as w, subprocess, json, base64, sys, time
from pathlib import Path
u=c.WinDLL('user32',use_last_error=True); k=c.WinDLL('kernel32',use_last_error=True)
def bind(lib,name,ret,args):
    f=getattr(lib,name);f.restype=ret;f.argtypes=args;return f
reg=bind(u,'RegisterClipboardFormatW',w.UINT,[w.LPCWSTR])
create=bind(u,'CreateWindowExW',w.HWND,[w.DWORD,w.LPCWSTR,w.LPCWSTR,w.DWORD,c.c_int,c.c_int,c.c_int,c.c_int,w.HWND,w.HMENU,w.HINSTANCE,c.c_void_p])
destroy=bind(u,'DestroyWindow',w.BOOL,[w.HWND]); op=bind(u,'OpenClipboard',w.BOOL,[w.HWND]); close=bind(u,'CloseClipboard',w.BOOL,[]); empty=bind(u,'EmptyClipboard',w.BOOL,[])
get=bind(u,'GetClipboardData',w.HANDLE,[w.UINT]); put=bind(u,'SetClipboardData',w.HANDLE,[w.UINT,w.HANDLE]); available=bind(u,'IsClipboardFormatAvailable',w.BOOL,[w.UINT])
alloc=bind(k,'GlobalAlloc',w.HGLOBAL,[w.UINT,c.c_size_t]); lock=bind(k,'GlobalLock',c.c_void_p,[w.HGLOBAL]); unlock=bind(k,'GlobalUnlock',w.BOOL,[w.HGLOBAL]); size=bind(k,'GlobalSize',c.c_size_t,[w.HGLOBAL]); free=bind(k,'GlobalFree',w.HGLOBAL,[w.HGLOBAL])
module=bind(k,'GetModuleHandleW',w.HMODULE,[w.LPCWSTR])
hwnd=create(0,'STATIC','CEP isolated native proof',0,0,0,0,0,w.HWND(-3),None,module(None),None)
assert hwnd,'window creation'
def opened():
    for _ in range(50):
        if op(hwnd):return
        time.sleep(.01)
    raise AssertionError('clipboard busy')
def install(values):
    opened()
    try:
        assert empty()
        for fmt,data in values.items():
            h=alloc(2,len(data));assert h
            ptr=lock(h);assert ptr
            c.memmove(ptr,data,len(data));unlock(h)
            if not put(fmt,h):
                free(h);raise AssertionError('SetClipboardData '+str(fmt))
    finally:close()
def read(formats):
    opened()
    try:
        result={}
        for f in formats:
            if not available(f):continue
            h=get(f);assert h
            ptr=lock(h);assert ptr
            result[f]=c.string_at(ptr,size(h));unlock(h)
        return result
    finally:close()
token='12345678-1234-1234-1234-123456789abc'
rich=reg('HTML Format');mapping=reg('Web Custom Format Map');witness=reg('Web Custom Format0');custom=reg('Web Custom Format1');source=reg('Chromium internal source URL');frame=reg('Chromium internal source RFH token');history=reg('CanIncludeInClipboardHistory');cloud=reg('CanUploadToCloudClipboard');unknown=reg('CEP proof unsupported arbitrary format')
fragment='<p><mark>Arabic \u0639</mark> <a href="https://example.org/x">link</a> SourceURL: authored text</p>'.encode()
def html(with_source):
    prefix=b'<html><body><!--StartFragment-->';suffix=b'<!--EndFragment--></body></html>'
    extra=b'SourceURL:http://localhost:4173/fixture\r\n' if with_source else b''
    def header(a,b,d,e):return ('Version:0.9\r\nStartHTML:%010d\r\nEndHTML:%010d\r\nStartFragment:%010d\r\nEndFragment:%010d\r\n'%(a,b,d,e)).encode()+extra
    start=len(header(0,0,0,0));return header(start,start+len(prefix)+len(fragment)+len(suffix),start+len(prefix),start+len(prefix)+len(fragment))+prefix+fragment+suffix+b'\0'
def fixture(with_source=True,private=True,unsupported=False):
    f={13:'Arabic \u0639 authored'.encode('utf-16le')+b'\0\0',rich:html(with_source),mapping:b'{"application/x-cep-clipboard-write-witness":"Web Custom Format0","application/x-cep-structured+json":"Web Custom Format1"}',witness:token.encode(),custom:b'{"probe":"exact"}',history:b'\0\0\0\0',cloud:b'\x01\0\0\0'}
    if private:f.update({source:b'private source\x00',frame:b'private frame\x00'})
    if unsupported:f[unknown]=b'unknown\x00'
    return f
exe=Path(sys.argv[1]).resolve()
def normalize(t=token):
    data='CLIPBOARD_NO_SOURCE_URL\t'+base64.b64encode(t.encode()).decode()+'\nQUIT\n'
    out=subprocess.check_output([str(exe),'platform'],input=data.encode(),timeout=20)
    return json.loads(out.splitlines()[0])
try:
    for has_source in [True,False]:
        f=fixture(has_source);install(f);before=read(f)
        r=normalize();assert r['ok'] and r['code']=='SOURCE_URL_REMOVED',r
        after=read(f);assert source not in after and frame not in after,after.keys()
        for key in [13,mapping,witness,custom,history,cloud]:assert before[key]==after[key],key
        assert after[rich].split(b'\0')[0]==html(False).split(b'\0')[0],(after[rich],html(False))
        assert normalize()['code']=='ALREADY_SOURCE_FREE'
        assert read(after)==after
        print('PASS actual Win32 exact privacy flags, custom content, UTF8 offsets, private source removal, idempotence; header_source='+str(has_source),flush=True)
    f=fixture();install(f);before=read(f);r=normalize('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');assert not r['ok'] and r['code']=='CLIPBOARD_NATIVE_WITNESS_CHANGED',r;assert read(f)==before
    print('PASS stale native witness rejected without mutation',flush=True)
    f=fixture(unsupported=True);install(f);before=read(f);r=normalize();assert not r['ok'] and r['code']=='CLIPBOARD_NATIVE_FORMAT_UNSUPPORTED',r;assert read(f)==before
    print('PASS unsupported format rejected without mutation',flush=True)
finally:
    opened()
    try:empty()
    finally:close();destroy(hwnd)
