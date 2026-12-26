// Fake data only. "Today" in these mockups is Oct 28, 2026.
const A = [
 ["Senior Frontend Engineer","Pinagsama Tech","interviewing","Hybrid",85000,"Oct 14, 2026"],
 ["Product Designer","Bayanihan Digital","offered","Remote",95000,"Sep 28, 2026"],
 ["Data Analyst","Bayanihan Digital","applied","Remote",60000,"Oct 24, 2026"],
 ["Backend Engineer","Kape Digital","screening","Hybrid",78000,"Oct 12, 2026"],
 ["QA Analyst","Haraya Solutions","applied","",0,"Oct 9, 2026","Applied 19 days ago"],
 ["Full Stack Developer","Mayon Software Labs","applied","On-site",65000,"Oct 6, 2026","Applied 22 days ago"],
 ["UI/UX Researcher","Kalayaan Logistics","saved","Remote",50000,""],
 ["Mobile Developer","Kape Digital","rejected","Remote",70000,"Sep 15, 2026"],
 ["Technical Writer","Pinagsama Tech","withdrawn","Hybrid",55000,"Sep 2, 2026"],
 ["DevOps Engineer","Mayon Software Labs","ghosted","On-site",0,"Aug 30, 2026"],
].map(([job,company,status,mode,salary,date,idle])=>({job,company,status,mode,salary,date,idle}));
const followUps = A.filter(a=>a.idle).reverse();
const state = new URLSearchParams(location.search).get("state") || "default";
const cap = s=>s[0].toUpperCase()+s.slice(1);
const peso = n=>n?"₱"+n.toLocaleString("en-PH")+" / month":"";
const stamp = a=>`<span class="stamp ${a.status}">${cap(a.status)}</span>`;
const dateText = a=>a.date||(a.status==="saved"?"Not applied yet":"");
const meta = a=>[a.mode, a.salary?`<b>${peso(a.salary)}</b>`:""].filter(Boolean).join(" · ");
const row = (a,{idle,current}={})=>`<li><a class="row" href="#"${current?' aria-current="page"':""}>
<span class="l"><span class="title">${a.job}</span>${stamp(a)}</span><span class="cap">${a.company}</span>
<span class="l3 cap"><span>${meta(a)}</span><span class="muted">${idle?a.idle:dateText(a)}</span></span></a></li>`;
const icon = d=>`<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const I = {
 list:'<rect x="4" y="4" width="16" height="16" rx="1"/><path d="M4 10h16M10 10v10"/>',
 cal:'<rect x="4" y="5" width="16" height="15" rx="1"/><path d="M4 10h16M8 3v4M16 3v4"/>',
 inbox:'<path d="M4 13l2-8h12l2 8v6H4zM4 13h5l1 2h4l1-2h5"/>',
 user:'<circle cx="12" cy="8" r="4"/><path d="M5 20c1-4 4-5 7-5s6 1 7 5"/>',
 plus:'<path d="M12 5v14M5 12h14"/>', doc:'<path d="M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5"/>',
 warn:'<path d="M12 4l9 16H3zM12 10v4M12 17v.5"/>',
};
const logo = icon('<path d="M3 4h18M10 10h10M10 14h10M10 18h7"/><path class="stampline" d="M7 4v17"/>');
const select = (label,opts)=>`<label>${label}<select>${opts.map(o=>`<option>${o}</option>`).join("")}</select></label>`;
const statusSelect = (all="All")=>select("Status",[all,"Saved","Applied","Screening","Interviewing","Offered","Accepted","Rejected","Withdrawn","Ghosted","Needs follow-up"]);
const sortSelect = select("Sort by",["Newest applied","Oldest applied","Recently updated","Least recently updated","Company A to Z","Company Z to A","Status order","Status, reversed"]);
const followView = ()=>`<p class="cap" style="margin-bottom:12px">2 applications need a follow-up</p><ul class="sheet">${followUps.map(a=>row(a,{idle:true})).join("")}</ul>`;
const addBtn = `<a class="btn primary" href="#">Add application</a>`;
// loading, empty and error are identical across directions; only the populated layout differs.
function shared(){
 if(state==="loading") return `<p class="cap muted" role="status" style="margin-bottom:12px">Starting up. This can take up to a minute the first time.</p>
 <span class="sr">Loading applications</span><ul class="sheet" aria-hidden="true">${'<li class="skel"><i></i><i></i><i></i></li>'.repeat(4)}</ul>`;
 if(state==="empty") return `<div class="empty">${icon(I.doc)}<h2>No applications yet.</h2><p class="cap muted">Add the first job you applied to.</p>${addBtn}</div>`;
 if(state==="error") return `<div class="banner" role="alert">${icon(I.warn)}<div><h2>Couldn't load applications.</h2><button class="btn">Retry</button></div></div>`;
 return null;
}
function shell(html){
 document.body.innerHTML = `<header class="appbar">${logo}Talaan</header>
 <nav class="nav" aria-label="Main"><a class="logo" href="#">${logo}Talaan</a>
 <a href="#" aria-current="page">${icon(I.list)}Applications</a><a href="#">${icon(I.cal)}Interviews</a>
 <a href="#" aria-label="Inbox, 3 to review">${icon(I.inbox)}Inbox<span class="badge" aria-hidden="true">3</span></a><a href="#">${icon(I.user)}Account</a></nav>
 <main>${html}</main><a class="fab" href="#" aria-label="Add application">${icon(I.plus)}</a>`;
}
