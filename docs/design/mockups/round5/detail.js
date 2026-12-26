// Three detail designs. Loaded after the list script; replaces its detail().
const D=new URLSearchParams(location.search).get("d")||"1";
const IV={0:[{when:"Oct 20, 2026, 10:00 AM PHT",day:["Oct","20"],mode:"Online",who:"Ana Santos",out:["offered","Good"],note:"Portfolio walkthrough."},
 {when:"Nov 2, 2026, 2:00 PM PHT",day:["Nov","2"],mode:"Online",who:"Mark Rivera",out:["saved","Pending"],note:"Technical round.",next:"In 5 days"}]};
const pickStatus=(a,i)=>`<select class="st" data-i="${i}" aria-label="Status">${[...STEPS,...CLOSED].map(k=>`<option value="${k}"${a.status===k?" selected":""}>${NAMES[k]}</option>`).join("")}</select>`;
const facts=a=>[["Monthly gross salary",peso(a.salary)],["Work mode",a.mode],["Date applied",a.date]].filter(r=>r[1]);
const links=()=>`<div class="btns"><a class="btn" href="#">Open job posting</a><a class="btn" href="#">Company website</a></div>`;
const actions=`<div class="btns end2"><a class="btn" href="#">Edit application</a><button class="btn danger">Delete</button></div>`;
const none=`<p class="cap muted">No interviews yet.</p>`;
const ivRow=v=>`<div class="iv"><div class="l"><b>${v.when}</b><span class="stamp ${v.out[0]}">${v.out[1]}</span></div><p class="cap">${v.mode} · ${v.who}</p><p class="cap muted">${v.note}</p>
<div>${v.next?`<button class="link">Add to calendar</button>`:""}<button class="link">Edit</button><button class="link">Delete</button></div></div>`;
const ivHead=`<div class="l h"><h3>Interviews</h3><button class="link">Add interview</button></div>`;
const noteText=i=>i===0?"Referral from a former teammate. Ask about the on-call setup.":"";
const track=a=>{const at=STEPS.indexOf(a.status);return at<0?"":`<div class="tr lab">${STEPS.map((s,x)=>`<span class="${x<=at?"on":""}${x===at?" now":""}"><i></i></span>`).join("")}</div>`};
const head=(a,extra="")=>`<div class="dh"><div><h1 tabindex="-1" autofocus style="outline:none">${a.job}</h1><p>${a.company}</p></div>${extra}</div>`;
let pane="overview";
const designs={
 // 1. Next step first
 1:(a,i)=>{const v=IV[i]||[],next=v.find(x=>x.next),past=v.filter(x=>!x.next);return `${head(a)}${track(a)}${pickStatus(a,i)}
 ${next?`<div class="next"><p class="cap"><b>Next interview · ${next.next}</b></p><p class="big">${next.when}</p><p class="cap">${next.mode} · ${next.who} · ${next.note}</p><div class="btns"><button class="btn primary">Add to calendar</button><button class="btn">Edit</button><button class="btn danger">Delete</button></div></div>`:""}
 <div class="tiles">${facts(a).map(r=>`<div><span class="cap">${r[0]}</span><b>${r[1]}</b></div>`).join("")}</div>${links()}
 ${noteText(i)?`<h3>Notes</h3><p>${noteText(i)}</p>`:""}${ivHead}${past.length?past.map(ivRow).join(""):next?`<p class="cap muted">No past interviews.</p>`:none}${actions}`},
 // 2. Tabs
 2:(a,i)=>{const v=IV[i]||[];return `${head(a)}<p class="sum">${[peso(a.salary),a.mode].filter(Boolean).join(" · ")}</p>${pickStatus(a,i)}
 <div class="tabs seg" role="group" aria-label="Section">${[["overview","Overview"],["interviews","Interviews"],["notes","Notes"]].map(([k,l])=>`<button data-pane="${k}" aria-pressed="${pane===k}">${l}</button>`).join("")}</div>
 ${pane==="overview"?`<dl>${facts(a).map(r=>`<div><dt class="cap">${r[0]}</dt><dd><b>${r[1]}</b></dd></div>`).join("")}</dl>${links()}${actions}`
 :pane==="interviews"?`${ivHead}${v.length?v.map(ivRow).join(""):none}`
 :`<p>${noteText(i)||'<span class="muted">No notes yet.</span>'}</p><div class="btns"><a class="btn" href="#">Edit notes</a></div>`}`},
 // 3. Dated timeline: only real dates (applied, interviews), newest first
 3:(a,i)=>{const v=IV[i]||[];const item=(day,body,cls="")=>`<li class="${cls}"><span class="day"><span>${day[0]}</span><b>${day[1]}</b></span><div>${body}</div></li>`;
 return `${head(a)}<p class="sum">${[peso(a.salary),a.mode].filter(Boolean).join(" · ")}</p>${links()}${pickStatus(a,i)}
 ${noteText(i)?`<div class="memo">${noteText(i)}</div>`:""}${ivHead}${v.length?"":none}<ol class="line">${[...v].reverse().map(x=>item(x.day,ivRow(x),x.next?"up":"")).join("")}${a.date?item(a.date.split(",")[0].split(" "),`<b>Applied</b><p class="cap muted">${a.date}</p>`):""}</ol>${actions}`}
};
detail=i=>`<div class="dx">${designs[D](A[i],i)}</div>`;
document.addEventListener("click",e=>{const b=e.target.closest("[data-pane]"); if(!b) return; pane=b.dataset.pane; const open=document.querySelector("#app").open; render(); if(open) document.querySelector("#app").showModal()});
render();
if(new URLSearchParams(location.search).has("open")&&innerWidth<1280) document.querySelector("#app").showModal();
