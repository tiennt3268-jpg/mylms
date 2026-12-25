// Exams that open only in Safe Exam Browser: the start page in the usual browser, and the way out of SEB afterwards.
const needsSeb=a=>!!a?.requireSeb&&!examToken&&!isInstructor()&&new Date()<=when(a.deadline);
const examOver=a=>!!state.assignmentSubmissions[submissionKey(a)]?.submitted||new Date()>when(a.deadline);

function examStartPage(a){
  const done=examOver(a);
  modal('Safe Exam Browser',`<form id="seb-form"><input type="hidden" name="assignmentId" value="${esc(a.id)}"><h2>${esc(a.title)}</h2><p>${a.openAt?`Opens ${date(a.openAt)} · `:''}Due ${date(a.deadline)}</p>${done?'<p>You have submitted this exam. It opens here again after the due date.</p>':`<p>This exam opens only in Safe Exam Browser, and you can submit it once. Save your other work and close other programs before you start.</p><p>Not installed yet? <a href="https://safeexambrowser.org/download_en.html" target="_blank" rel="noopener">Download Safe Exam Browser</a>, install it, then come back to this page.</p><p id="seb-file" hidden>Did nothing open? <a href="#">Download the exam file</a> and open it within 15 minutes.</p>`}<div class="form-actions">${button('Back','close')}${done?'':button('Start exam','start-seb','arrow',true)}</div></form>`);
}

const examGo=go;
go=function(page,opts={}){
  const a=session&&page==='assignment'&&getAssignment(opts.assignmentId||route.assignmentId);
  return a&&needsSeb(a)?examStartPage(a):examGo(page,opts);
};
const examAct=act;
act=async function(action){
  if(action!=='start-seb')return examAct(action);
  const assignmentId=$('#seb-form').elements.assignmentId.value;
  const {file,link}=await memberRequest('seb-launch',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({assignmentId})});
  $('#seb-file a').href=file;$('#seb-file').hidden=false;
  location.href=link;
};

const examAssignmentPage=assignmentPage;
assignmentPage=function(){
  const html=examAssignmentPage(),a=getAssignment();
  return examToken&&a?`<p class="exam-close"${examOver(a)?'':' hidden'}>${closeSebLink}</p>`+html:html;
};
setInterval(()=>{const link=$('.exam-close[hidden]'),a=link&&getAssignment();if(a&&examOver(a))link.hidden=false},5000);
