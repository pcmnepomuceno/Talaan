// Data and helpers on top of ../shared.js. "Today" is Oct 28, 2026. All changes reset on reload.
const TODAY = new Date("Oct 28, 2026");
const NAMES = {all:"All",saved:"Saved",applied:"Applied",screening:"Screening",interviewing:"Interviewing",offered:"Offered",follow:"Follow-up",accepted:"Accepted",rejected:"Rejected",withdrawn:"Withdrawn",ghosted:"Ghosted"};
const TABS = ["all","saved","applied","screening","interviewing","offered","follow"];
const CLOSED = ["accepted","rejected","withdrawn","ghosted"];
const QS=new URLSearchParams(location.search);
let tab=QS.get("tab")||"all", sort="new", view=QS.get("view")||localStorage.getItem("mock-view")||"cards";
let panel=QS.has("open")?+QS.get("open"):null; // register row shown in the desktop side panel
// round 13: eight sorts. "Updated" is faked: UPD ranks each row (higher = touched more recently).
const SORTS=[["new","Newest applied"],["old","Oldest applied"],["upd","Recently updated"],["upo","Least recently updated"],["co","Company A to Z"],["coz","Company Z to A"],["st","Status order"],["str","Status reversed"]];
const ORDER=["saved","applied","screening","interviewing","offered","accepted","rejected","withdrawn","ghosted"];
const UPD=[4,2,9,5,8,7,1,3,6,0];
const initials = c=>c.split(" ").slice(0,2).map(w=>w[0]).join("");
const tile = a=>`<span class="tile" aria-hidden="true">${initials(a.company)}</span>`;
function when(a){
 if(!a.date) return "Not applied yet";
 if(tab==="follow") return a.idle;
 const d=Math.round((TODAY-new Date(a.date))/864e5);
 return "Applied "+(d<14?`${d} days ago`:d<60?`${Math.floor(d/7)} weeks ago`:`on ${a.date}`);
}
// filters shared by Cards and Register; status is the stage rail, search is the search field
let q="";
const F={from:"",to:"",modes:new Set(),iv:false};
const MODES=["On-site","Hybrid","Remote","Not set"], WITH_IV=[0,1,7];
const day=s=>+new Date(s+"T00:00");
const hit=a=>(a.job+" "+a.company).toLowerCase().includes(q.toLowerCase());
const passes=a=>hit(a)
 &&(!F.from||a.date&&+new Date(a.date)>=day(F.from))&&(!F.to||a.date&&+new Date(a.date)<=day(F.to))
 &&(!F.modes.size||F.modes.has(a.mode||"Not set"))&&(!F.iv||WITH_IV.includes(A.indexOf(a)));
const count=k=>k==="follow"?followUps.filter(a=>a.idle&&hit(a)).length:A.filter(a=>(k==="all"||a.status===k)&&passes(a)).length;
const byMonth=()=>tab!=="follow"&&(sort==="new"||sort==="old");
const month=a=>a.date?new Date(a.date).toLocaleString("en-US",{month:"long",year:"numeric"}):"Not applied yet";
const groups=list=>{const g=[];for(const a of list){const m=byMonth()?month(a):"";if(!g.length||g.at(-1)[0]!==m)g.push([m,[]]);g.at(-1)[1].push(a)}return g};
const visible = ()=>{
 const list = tab==="follow" ? followUps.filter(a=>a.idle&&hit(a)) : A.filter(a=>(tab==="all"||a.status===tab)&&passes(a));
 const t = a=>a.date?+new Date(a.date):0;
 return tab==="follow"?list:[...list].sort(sort==="new"?(x,y)=>t(y)-t(x):sort==="old"?(x,y)=>(t(x)||9e15)-(t(y)||9e15):sort==="upd"?(x,y)=>UPD[A.indexOf(y)]-UPD[A.indexOf(x)]:sort==="upo"?(x,y)=>UPD[A.indexOf(x)]-UPD[A.indexOf(y)]:sort==="coz"?(x,y)=>y.company.localeCompare(x.company):sort==="st"?(x,y)=>ORDER.indexOf(x.status)-ORDER.indexOf(y.status):sort==="str"?(x,y)=>ORDER.indexOf(y.status)-ORDER.indexOf(x.status):(x,y)=>x.company.localeCompare(y.company));
};
const toggle = ()=>`<div class="toggle" role="group" aria-label="View">
<button data-view="cards" aria-pressed="${view==="cards"}">Cards</button><button data-view="register" aria-pressed="${view==="register"}">Register</button></div>`;
const sorter = ()=>tab==="follow"?"":`<select class="sort" aria-label="Sort by">${SORTS.map(([v,l])=>`<option value="${v}"${sort===v?" selected":""}>${l}</option>`).join("")}</select>`;
const tabButtons = keys=>keys.map(k=>`<button data-tab="${k}" aria-pressed="${tab===k}">${NAMES[k]}</button>`).join("");
const followNote = list=>tab==="follow"&&list.length?`<p class="cap note">${list.length} application${list.length>1?"s need":" needs"} a follow-up</p>`:"";
const fset=()=>!!(F.from||F.to||F.modes.size||F.iv);
const fnote=()=>tab==="follow"&&fset()?`<p class="cap fnote">Filters don't apply to <span style="white-space:nowrap">Follow-up</span>.</p>`:"";
const nothing = ()=>`<div class="empty panel">${icon(I.doc)}<h2>${tab==="follow"?"Nothing to follow up on right now.":"No applications with this status."}</h2><button class="btn" data-tab="all">Show all</button></div>`;
const register = list=>`<div class="reg panel"><div class="th" aria-hidden="true"><span>Job and company</span><span>Status</span><span>Work mode</span><span class="end">Monthly salary</span><span class="end">Date applied</span></div><ul>${groups(list).map(([m,items])=>(m?`<li class="mh"><h3>${m}</h3></li>`:"")+items.map(a=>`<li><button class="r1" data-open="${A.indexOf(a)}"${panel===A.indexOf(a)&&view==="register"&&innerWidth>=1024?" aria-current=true":""}><span style="min-width:0"><b class="n">${a.job}</b><span class="cap n">${a.company}</span>${tab==="follow"?`<span class="cap n sub">${a.idle}</span>`:""}</span><span>${stamp(a)}</span><span class="x cap">${a.mode}</span><span class="x cap end"><b>${peso(a.salary)}</b></span><span class="x cap muted end">${tab==="follow"?a.idle:dateText(a)}</span></button></li>`).join("")).join("")}</ul></div>`;
function toast(text){const t=document.createElement("div");t.className="toast";t.setAttribute("role","status");t.textContent=text;document.body.append(t);setTimeout(()=>t.remove(),2500)}
function setStatus(i,s){A[i].status=s; if(s!=="applied")A[i].idle=undefined; render(); toast("Status updated.");}
// each page defines render(); loading, empty and error come from ../shared.js
document.addEventListener("click",e=>{
 const b=e.target.closest("[data-tab],[data-view],[data-status]");
 document.querySelectorAll("details.menu[open]").forEach(d=>{if(!d.contains(e.target))d.open=false});
 if(!b) return;
 if(b.dataset.tab){tab=b.dataset.tab;render()}
 else if(b.dataset.view){view=b.dataset.view;panel=null;localStorage.setItem("mock-view",view);render()}
 else setStatus(+b.dataset.i,b.dataset.status);
 document.querySelector(`[data-tab="${tab}"][aria-pressed]`)?.scrollIntoView({block:"nearest",inline:"nearest"});
});
document.addEventListener("change",e=>{if(e.target.matches(".sort")){sort=e.target.value;render();document.querySelector(".sort").focus()}});
document.addEventListener("keydown",e=>{if(e.key==="Escape")document.querySelectorAll("details.menu[open]").forEach(d=>{d.open=false;d.firstElementChild.focus()})});
