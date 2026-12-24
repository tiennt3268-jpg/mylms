// Vercel rejects request bodies over 4.5 MB: send bigger files in parts, which server/app.js joins again.
const directFetch=window.fetch.bind(window),uploadPartSize=4*1024*1024;
window.fetch=async function(input,options={}){
  const body=options.body,size=body?.size??body?.byteLength??0;
  if(size<=uploadPartSize)return directFetch(input,options);
  const id=crypto.randomUUID(),parts=Math.ceil(size/uploadPartSize);
  for(let part=0;part<parts;part++){
    const response=await directFetch('/api/member/upload-part?id='+id+'&part='+part,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/octet-stream'},body:body.slice(part*uploadPartSize,(part+1)*uploadPartSize)});
    if(!response.ok)return response;
  }
  return directFetch(input,{...options,body:null,headers:{...options.headers,'X-Upload-Id':id,'X-Upload-Parts':String(parts)}});
};
