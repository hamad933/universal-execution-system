export function downloadLocalFile(document:Document,file:Blob,name:string){
  const url=URL.createObjectURL(file),link=document.createElement('a');
  link.href=url;
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
