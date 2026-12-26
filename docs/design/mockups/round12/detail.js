// Three detail designs. Loaded after the list script; replaces its detail().
const D=new URLSearchParams(location.search).get("d")||"1";
const IV={0:[{when:"Oct 16, 2026, 3:00 PM PHT",day:["Oct","16"],mode:"Online",who:"Jo Cruz",out:["offered","Good"],note:"Intro call with the recruiter."},
 {when:"Oct 18, 2026, 9:00 AM PHT",day:["Oct","18"],mode:"Async",who:"Ana Santos",out:["saved","Pending"],note:"Take-home exercise."},{when:"Oct 20, 2026, 10:00 AM PHT",day:["Oct","20"],mode:"Online",who:"Ana Santos",out:["offered","Good"],note:"Portfolio walkthrough."},
 {when:"Nov 2, 2026, 2:00 PM PHT",day:["Nov","2"],mode:"Online",who:"Mark Rivera",out:["saved","Pending"],note:"Technical round.",next:"In 5 days"}],
 1:[{when:"Oct 7, 2026, 1:00 PM PHT",day:["Oct","7"],mode:"Online",who:"Ana Santos",out:["offered","Good"],note:"Design review."}],
 7:[{when:"Sep 22, 2026, 11:00 AM PHT",day:["Sep","22"],mode:"On-site",who:"Jo Cruz",out:["rejected","Bad"],note:"Technical round."}]};
const pickStatus=(a,i)=>`<select class="st" data-i="${i}" aria-label="Status">${[...STEPS,...CLOSED].map(k=>`<option value="${k}"${a.status===k?" selected":""}>${NAMES[k]}</option>`).join("")}</select>`;
const facts=a=>[["Monthly gross salary",peso(a.salary)],["Work mode",a.mode],["Date applied",a.date]].filter(r=>r[1]);
const links=()=>`<div class="btns"><a class="btn" href="#">Open job posting</a><a class="btn" href="#">Company website</a></div>`;
const actions=`<div class="btns end2"><a class="btn" href="#">Edit application</a><button class="btn danger">Delete</button></div>`;
const none=`<p class="cap muted">No interviews yet.</p>`;
const PEN="M4 20h4L19 9l-4-4L4 16zM13 7l4 4", BIN="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5";
const ic=(d,label)=>`<button class="ic" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg></button>`;
const ivRow=v=>`<div class="iv"><div class="ivf"><b>${v.when}</b><span class="tools2">${ic(PEN,`Edit interview, ${v.when}`)}${ic(BIN,`Delete interview, ${v.when}`)}</span></div>
<div class="ivf"><div><p class="cap">${v.mode} · ${v.who}</p><p class="cap muted">${v.note}</p></div><span class="stamp ${v.out[0]}">${v.out[1]}</span></div>
${v.next?`<button class="link">Add to calendar</button>`:""}</div>`;
const ivHead=`<div class="l h"><h3>Interviews</h3><button class="link">Add interview</button></div>`;
const noteText=i=>i===0?"Referral from a former teammate. Ask about the on-call setup.":"";
const track=a=>{const at=STEPS.indexOf(a.status);return at<0?"":`<div class="tr lab">${STEPS.map((s,x)=>`<span class="${x<=at?"on":""}${x===at?" now":""}"><i></i></span>`).join("")}</div>`};
const head=(a,extra="")=>`<div class="dh"><div><h1 tabindex="-1" autofocus style="outline:none">${a.job}</h1><p>${a.company}</p></div>${extra}</div>`;
let pane="overview";
const E=new URLSearchParams(location.search).get("e")||"icons";
const svg=d=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const tools=`<div class="tools2">${E==="icons"
 ?`<a class="ic" href="#" aria-label="Edit application" title="Edit application">${svg("M4 20h4L19 9l-4-4L4 16zM13 7l4 4")}</a><button class="ic danger" aria-label="Delete application" title="Delete application">${svg("M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5")}</button>`
 :`<a class="btn" href="#">Edit</a><button class="btn danger">Delete</button>`}</div>`;
const designs={
 // 1. Next step first
 1:(a,i)=>{const v=IV[i]||[],next=v.find(x=>x.next),past=v.filter(x=>!x.next);return `${head(a,tools)}${bar(a,i)}
 ${next?`<div class="next"><div class="nh"><p class="cap"><b>Next interview · ${next.next}</b></p><span class="tools2"><button class="ic" aria-label="Edit interview" title="Edit interview">${svg("M4 20h4L19 9l-4-4L4 16zM13 7l4 4")}</button><button class="ic danger" aria-label="Delete interview" title="Delete interview">${svg("M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5")}</button></span></div><p class="big">${next.when}</p><div class="nf"><p class="cap">${next.mode} · ${next.who}<br>${next.note}</p><button class="btn primary">Add to calendar</button></div></div>`:""}
 <div class="tiles">${facts(a).map(r=>`<div><span class="cap">${({"Monthly gross salary":"Monthly gross","Date applied":"Applied"})[r[0]]||r[0]}</span><b>${String(r[1]).replace(" / month","")}</b></div>`).join("")}</div>${links()}
 ${noteText(i)?`<h3>Notes</h3><p>${noteText(i)}</p>`:""}${ivHead}${past.length?past.map(ivRow).join(""):next?`<p class="cap muted">No past interviews.</p>`:none}`},
 // 2. Tabs
 2:(a,i)=>{const v=IV[i]||[];return `${head(a)}<p class="sum">${[peso(a.salary),a.mode].filter(Boolean).join(" · ")}</p>${bar(a,i)}
 <div class="tabs seg" role="group" aria-label="Section">${[["overview","Overview"],["interviews","Interviews"],["notes","Notes"]].map(([k,l])=>`<button data-pane="${k}" aria-pressed="${pane===k}">${l}</button>`).join("")}</div>
 ${pane==="overview"?`<dl>${facts(a).map(r=>`<div><dt class="cap">${r[0]}</dt><dd><b>${r[1]}</b></dd></div>`).join("")}</dl>${links()}${actions}`
 :pane==="interviews"?`${ivHead}${v.length?v.map(ivRow).join(""):none}`
 :`<p>${noteText(i)||'<span class="muted">No notes yet.</span>'}</p><div class="btns"><a class="btn" href="#">Edit notes</a></div>`}`},
 // 3. Dated timeline: only real dates (applied, interviews), newest first
 3:(a,i)=>{const v=IV[i]||[];const item=(day,body,cls="")=>`<li class="${cls}"><span class="day"><span>${day[0]}</span><b>${day[1]}</b></span><div>${body}</div></li>`;
 return `${head(a)}<p class="sum">${[peso(a.salary),a.mode].filter(Boolean).join(" · ")}</p>${links()}${pickStatus(a,i)}
 ${noteText(i)?`<div class="memo">${noteText(i)}</div>`:""}${ivHead}${v.length?"":none}<ol class="line">${[...v].reverse().map(x=>item(x.day,ivRow(x),x.next?"up":"")).join("")}${a.date?item(a.date.split(",")[0].split(" "),`<b>Applied</b><p class="cap muted">${a.date}</p>`):""}</ol>${actions}`}
};
const LINE=["saved","applied","screening","interviewing","offered","accepted"];
const B="3", V=new URLSearchParams(location.search).get("v")||"1";
let last=null;
const chev=d=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
// S=confirm: nothing is sent until Save. S=auto: sent 1.5 s after the last change.
const S=new URLSearchParams(location.search).get("s")||"confirm";
let draft=null, saved=null, timer=null, sent=0;
const shown=i=>draft&&draft.i===i?draft.status:A[i].status;
function bar(a,i){
 const st=shown(i), at=LINE.indexOf(st), prev=at>0?LINE[at-1]:"", next=at>=0&&at<5?LINE[at+1]:"";
 const arrow=(k,d,word)=>`<button class="ar" data-move="${k}" data-i="${i}" aria-label="${k?`${word} ${NAMES[k]}`:word}" title="${k?NAMES[k]:""}"${k?"":" disabled"}>${chev(d)}</button>`;
 const select=`<select class="st2" data-i="${i}" id="st-${i}">${[...LINE,"rejected","withdrawn","ghosted"].map(k=>`<option value="${k}"${st===k?" selected":""}>${NAMES[k]}</option>`).join("")}</select>`;
 const pending=draft&&draft.i===i;
 const acts=S==="confirm"?(pending?`<button class="undo" data-cancel>Cancel</button><button class="save" data-save>Save</button>`:"")
   :(pending?`<span>Saving…</span><button class="undo" data-cancel>Undo</button>`:saved&&saved.i===i?`<span>Saved</span><button class="undo" data-undo>Undo</button>`:"");
 const line=at<0?`<div class="closed" aria-hidden="true"></div>`:`<div class="segs" aria-hidden="true">${LINE.map((k,x)=>`<span class="${x<=at?"on":""}"><i></i></span>`).join("")}</div>`;
 return `<div class="sb u3 v2 ${st}" data-i="${i}"><div class="top2"><label class="lbl" for="st-${i}">Status</label><span class="acts" role="status">${acts}</span></div>
 <div class="r"><span class="name">${select}</span>${arrow(prev,"M15 5l-7 7 7 7","Back to")}${arrow(next,"M9 5l7 7-7 7","Forward to")}</div>${line}</div>
 <p class="mockn">Mockup only: ${sent} sent to the server</p>`;
}
// update in place so the phone sheet stays open
function paint(i){
 document.querySelectorAll(".dx").forEach(x=>x.outerHTML=detail(i));
 document.querySelector("#results").innerHTML=listHTML(); recount();
}
function commit(){
 clearTimeout(timer); if(!draft) return;
 const {i,status}=draft; saved={i,prev:A[i].status}; A[i].status=status; A[i].idle=undefined; draft=null; sent++; paint(i);
}
function move(i,k){
 if(!k||shown(i)===k) return;
 clearTimeout(timer); draft=k===A[i].status?null:{i,status:k}; saved=null; paint(i);
 if(S==="auto"&&draft) timer=setTimeout(commit,1500);
}
let downX=null, swiped=false;
document.addEventListener("pointerdown",e=>{swiped=false;downX=e.target.closest(".sb")&&!e.target.closest(".ar,.acts")&&!(e.pointerType==="mouse"&&e.target.closest("select"))?e.clientX:null});
document.addEventListener("pointerup",e=>{
 const box=e.target.closest(".sb"); if(downX===null||!box) return;
 const dx=e.clientX-downX; downX=null; if(Math.abs(dx)<50) return;
 swiped=true; const i=+box.dataset.i, at=LINE.indexOf(shown(i)); if(at>=0) move(i,LINE[at+(dx>0?1:-1)]);
});
document.addEventListener("click",e=>{
 if(swiped){swiped=false;return}
 if(e.target.closest("[data-save]")) return commit();
 if(e.target.closest("[data-cancel]")){clearTimeout(timer);const i=draft.i;draft=null;return paint(i)}
 if(e.target.closest("[data-undo]")){draft={i:saved.i,status:saved.prev};commit();saved=null;return paint(+document.querySelector(".sb").dataset.i)}
 const m=e.target.closest("[data-move]"); if(m) move(+m.dataset.i,m.dataset.move);
});
document.addEventListener("change",e=>{if(e.target.matches(".st2")) move(+e.target.dataset.i,e.target.value)});
// closing the sheet: auto saves what is pending, confirm drops it
document.addEventListener("close",e=>{if(e.target.id!=="app"||!draft)return; if(S==="auto")commit(); else {const i=draft.i;draft=null;paint(i)}},true);
detail=i=>`<div class="dx">${designs[innerWidth>=1024?1:2](A[i],i)}</div>`;
document.addEventListener("click",e=>{const b=e.target.closest("[data-pane]"); if(!b) return; pane=b.dataset.pane; const open=document.querySelector("#app").open; render(); if(open) document.querySelector("#app").showModal()});
render();
if(new URLSearchParams(location.search).has("open")&&innerWidth<1024) document.querySelector("#app").showModal();
