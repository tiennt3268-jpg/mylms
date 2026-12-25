let signInReason='';
function authStatus(text){const status=document.querySelector('#sign-in-status');if(status)status.textContent=text}

loginPage=()=>examToken?`<div class="login-shell"><div class="login-accent">MyLMS</div><section class="login-box"><h2>Exam</h2><p id="sign-in-status" class="auth-status" role="status">Opening your exam…</p><p class="exam-close" hidden>${closeSebLink}</p></section></div>`:`<div class="login-shell"><div class="login-accent">MyLMS</div><section class="login-box"><h2>Sign in</h2><p>Use your UEH Google account.</p><div id="google-button"></div><p id="sign-in-status" class="auth-status" role="status">${esc(signInReason)}</p></section></div>`;

async function openSession(){
  try{
    const linkError=examToken?await enterExam():'';
    const response=await fetch('/api/auth/session',{cache:'no-store'}),data=await response.json();
    if(!response.ok)throw Error(data.error);
    if(examToken&&!data.user?.exam){authStatus(linkError);$('.exam-close').hidden=false;return}
    if(data.user)return startSession(data.user);
    await showGoogleButton(data.clientId);
  }catch(error){authStatus(error.message)}
}
function startSession(user){
  // Each account has its own browser storage, so people sharing a computer never see each other's drafts.
  if(localStorage.getItem('mylms-user')!==user.sub){localStorage.setItem('mylms-user',user.sub);location.reload();return}
  signInReason='';session=user;
  if(user.exam)route={page:'assignment',classId:user.exam.classId,assignmentId:user.exam.id};
  render();
}
async function showGoogleButton(clientId){
  if(!window.google?.accounts?.id)await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.onload=resolve;script.onerror=()=>reject(Error('Google sign-in could not load. Check your connection and reload the page.'));document.head.append(script)});
  google.accounts.id.initialize({client_id:clientId,callback:finishGoogleSignIn});
  google.accounts.id.renderButton(document.querySelector('#google-button'),{theme:'outline',size:'large',text:'signin_with'});
}
async function finishGoogleSignIn({credential}){
  authStatus('Signing in…');
  try{
    const response=await fetch('/api/auth/google',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({credential})}),data=await response.json();
    if(!response.ok)throw Error(data.error);
    startSession(data.user);
  }catch(error){authStatus(error.message)}
}

const pageAct=act;
act=async function(action,value){
  if(action==='signout'){
    if(route.page==='assignment'&&!isInstructor())draft();
    const response=await fetch('/api/auth/signout',{method:'POST'});
    if(!response.ok)return toast('Could not sign out. Please try again.');
    session=null;location.reload();return;
  }
  if(action==='account')return go('profile');
  return pageAct(action,value);
};
document.addEventListener('DOMContentLoaded',openSession);
