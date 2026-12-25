// Safe Exam Browser (SEB) opens MyLMS at '#seb=<exam link>'. That address stays unchanged during the exam (see recordPage):
// SEB computes its proof from it, and reloading the page must still find the exam.
const examToken=location.hash.startsWith('#seb=')?location.hash.slice(5):'';
let examProof='';
const closeSebLink='<a class="btn primary" href="/api/seb/quit">Close Safe Exam Browser</a>';
const plainFetch=window.fetch.bind(window);
window.fetch=(input,options={})=>plainFetch(input,examProof?{...options,headers:{...options.headers,'X-MyLMS-Seb':examProof}}:options);

function sebKeysReady(){} // SEB for Mac calls this by name
async function enterExam(){
  document.body.classList.add('exam-mode');
  // SEB may add its JavaScript interface a moment after the page starts. Older Windows versions have none and use a header.
  for(let i=0;i<30&&!examProof;i++){
    const security=window.SafeExamBrowser?.security;
    if(security?.configKey?.length===64)examProof=security.configKey;
    else{if(i%10===0)security?.updateKeys?.(sebKeysReady);await new Promise(resolve=>setTimeout(resolve,100))}
  }
  const response=await fetch('/api/seb/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:examToken})});
  return response.ok?'':(await response.json()).error;
}
