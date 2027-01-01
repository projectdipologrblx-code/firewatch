const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);

/* ---------- time ---------- */
const PHT={timeZone:"Asia/Manila"};
const dayOf=d=>d.toLocaleDateString("en-US",{...PHT,month:"long",day:"numeric",year:"numeric"});
const clock=d=>d.toLocaleTimeString("en-US",{...PHT,hour:"numeric",minute:"2-digit"});
// "January 1, 1:27 AM"; the year appears only when it is not the current one.
function when(v){
  if(!v)return "—";
  const d=new Date(v),y=x=>x.toLocaleDateString("en-US",{...PHT,year:"numeric"});
  return `${d.toLocaleDateString("en-US",{...PHT,month:"long",day:"numeric",...(y(d)===y(new Date())?{}:{year:"numeric"})})}, ${clock(d)}`;
}
// Source times are Philippine local time without a zone.
function sourceTime(v){
  if(!v)return "Source time not provided";
  const d=new Date(v.replace(" ","T")+"+08:00");
  return `${dayOf(d)} · ${clock(d)}`;
}

/* ---------- labels and icons ---------- */
const LABEL={active:"Active",pending:"Pending",closed:"Closed",unverified:"Unverified"};
const FILTER={...LABEL,pending:"For Verification"};
const PATHS={
  home:"M3 11l9-8 9 8v10h-6v-6H9v6H3z",
  flame:"M12 3c1 5 7 6 7 12a7 7 0 01-14 0c0-3 2-5 3-6 0 3 1 4 2 4 2-2 0-6 2-10z",
  search:"M11 4a7 7 0 100 14 7 7 0 000-14zm5 12l5 5",
  clock:"M12 3a9 9 0 100 18 9 9 0 000-18zm0 4v5l4 2",
  info:"M12 3a9 9 0 100 18 9 9 0 000-18zm0 8v6m0-10v.1",
  active:"M12 4l9 16H3zm0 6v4m0 3v.1",
  pending:"M12 3a9 9 0 100 18 9 9 0 000-18zM9.5 9.5a2.5 2.5 0 113.5 2.3c-.7.3-1 .8-1 1.7m0 3v.1",
  closed:"M12 3a9 9 0 100 18 9 9 0 000-18zM8 12.5l3 3 5-6",
  unverified:"M12 3a9 9 0 100 18 9 9 0 000-18zM8 12h8",
  chevron:"M6 9l6 6 6-6",
  pin:"M12 21s7-6 7-12a7 7 0 10-14 0c0 6 7 12 7 12zm0-9a3 3 0 100-6 3 3 0 000 6z"
};
const icon=(n,cls="")=>`<svg class="ico ${cls}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${PATHS[n]}"/></svg>`;
const SOURCE='<a href="https://txtfire.net/alerts-2/" rel="noopener" target="_blank">TXTFIRE</a>';
const badge=(c,status="")=>`<span class="badge ${esc(c)}">${icon(c)}${esc(LABEL[c])}${c==="unverified"&&!/negative|false/i.test(status)?" · needs review":""}</span>`;

/* ---------- collapsible sections ---------- */
// Open state is kept here so the 15 s refresh never closes what the reader opened.
const opened=new Map(),timelines=new Map();
function fold(key,head,body,{open=false,cls=""}={}){
  const id="f-"+key.replace(/[^\w-]/g,"");
  return `<div class="fold ${cls}" data-fold="${esc(key)}" data-default="${open?1:0}"><button type="button" class="fold-head" aria-expanded="${open}" aria-controls="${id}">${head}${icon("chevron","chev")}</button><div class="fold-body" id="${id}"><div>${body}</div></div></div>`;
}
function setFold(el,open){
  el.classList.toggle("is-open",open);
  el.querySelector(".fold-head").setAttribute("aria-expanded",open);
  el.querySelector(".fold-body").inert=!open;
}
function restore(root){
  root.querySelectorAll("[data-fold]").forEach(el=>{
    const open=opened.get(el.dataset.fold)??el.dataset.default==="1";
    setFold(el,open);
    if(open&&el.dataset.timeline)loadTimeline(el);
  });
  root.querySelectorAll("[data-more]").forEach(b=>setMore(b,!!opened.get(b.dataset.more)));
}
// Long text: preview with Show more / Show less.
function long(key,text,limit=160){
  const value=String(text??""),lines=value.split(/\n|(?=->)/).map(l=>l.trim()).filter(Boolean);
  const isLong=value.length>limit||lines.length>3;
  const id="t-"+key.replace(/[^\w-]/g,"");
  return `<div class="long"><p class="source-text ${isLong?"clamp":""}" id="${id}">${esc(lines.join("\n"))}</p>${isLong?`<button type="button" class="more" data-more="${esc(key)}" aria-controls="${id}" aria-expanded="false">Show more</button>`:""}</div>`;
}
function setMore(button,open){
  button.setAttribute("aria-expanded",open);
  button.textContent=open?"Show less":"Show more";
  button.previousElementSibling.classList.toggle("clamp",!open);
}

/* ---------- timelines ---------- */
const steps=list=>`<ol class="line">${list.map(x=>`<li class="${esc(x.classification)}"><div class="step">${badge(x.classification,x.status)}<p class="step-status">${esc(x.status_display||x.status)}</p><p class="meta">${icon("clock")}Source: ${esc(sourceTime(x.source_timestamp))}</p><p class="meta">Observed: ${esc(when(x.observed_at))}</p>${x.raw_text?fold("raw-"+x.id,"<span>Original source text</span>",long("rawt-"+x.id,x.raw_text),{cls:"plain"}):""}</div></li>`).join("")}</ol>`;
async function loadTimeline(el){
  const id=el.dataset.timeline,version=el.dataset.version,box=el.querySelector(".timeline");
  let hit=timelines.get(id);
  if(!hit||hit.version!==version){
    box.innerHTML='<div class="skeleton small" aria-label="Loading timeline"></div>';
    try{hit={version,list:(await api("/api/incident?id="+encodeURIComponent(id))).observations};timelines.set(id,hit);}
    catch{box.innerHTML='<p class="notice">Timeline could not be loaded. Close and reopen to retry.</p>';return;}
  }
  box.innerHTML=steps(hit.list);restore(box);
}

/* ---------- incident and alert cards ---------- */
const DAY=864e5;
function card(i,{timeline=false,source="",sourceKey=""}={}){
  const quiet=i.classification==="active"&&Date.now()-Date.parse(i.last_seen_at)>DAY;
  const differs=i.reported_display&&i.reported_display.toLowerCase()!==String(i.status_display).toLowerCase();
  return `<article class="card ${esc(i.classification)}">
<div class="card-top">${badge(i.classification,i.current_status)}${quiet?'<span class="tag">No change in 24 h+</span>':""}</div>
<h3><a href="/incident/${esc(i.id)}">${icon("pin")}<span>${esc(i.location_display||i.location)}</span></a></h3>
<p class="status-line"><span>Source reports</span> <b>${esc(i.status_display||i.current_status)}</b></p>
${differs?`<p class="meta">This alert said: ${esc(i.reported_display)}</p>`:""}
<p class="meta">${icon("clock")}${i.source_timestamp?"First reported "+esc(sourceTime(i.source_timestamp)):"Source time not provided"}</p>
<p class="meta">Last change seen: ${esc(when(i.last_seen_at))}</p>
${source?fold("src-"+sourceKey,"<span>Original source text</span>",long("srct-"+sourceKey,source),{cls:"plain"}):""}
${timeline?`<div data-timeline="${esc(i.id)}" data-version="${esc(i.updated_at)}" class="fold plain" data-fold="tl-${esc(i.id)}" data-default="0"><button type="button" class="fold-head" aria-expanded="false" aria-controls="tl-${esc(i.id)}"><span>Timeline</span>${icon("chevron","chev")}</button><div class="fold-body" id="tl-${esc(i.id)}"><div><div class="timeline"></div></div></div></div>`:""}
</article>`;
}
function parent(g,index,opts){
  const total=g.items.length,unread=+g.unreadable||0;
  const note=unread?`<p class="notice">${unread} part${unread>1?"s":""} of this alert could not be separated reliably. Check the original text.</p>`:"";
  if(total<2&&!unread)return card(g.items[0],{...opts,source:g.raw_text||g.items[0].original_text,sourceKey:g.id});
  const peek=g.items.map(i=>`<span class="peek ${esc(i.classification)}"><i></i>${esc(i.location_display)} · ${esc(LABEL[i.classification])}</span>`).join("");
  const head=`<span class="alert-head"><span class="alert-icon">${icon("flame")}</span><span class="alert-title"><b>Fire Alert</b><small>${esc(sourceTime(g.source_timestamp))}</small><span class="count">${total} incident${total>1?"s":""}</span></span><span class="peeks">${peek}</span></span>`;
  const body=`${note}<div class="grid-cards">${g.items.map(i=>card(i,opts)).join("")}</div>${fold("src-"+g.id,"<span>Original source text</span>",long("srct-"+g.id,g.raw_text),{cls:"plain"})}`;
  return `<section class="alert">${fold("al-"+g.id,head,body,{open:index<3})}</section>`;
}
const feed=(groups,opts)=>`<div class="feed">${groups.map((g,n)=>parent(g,n,opts)).join("")}</div>`;
const empty=(t,title="Nothing to show")=>`<div class="empty">${icon("search")}<h2>${title}</h2><p>${t}</p></div>`;
const skeletons='<div class="skeleton" aria-label="Loading"></div><div class="skeleton"></div>';

/* ---------- website status and source collection ---------- */
function indicator(state,reason=""){
  const el=$("#site");
  if(el.dataset.state!==state){el.dataset.state=state;el.className="site "+state;el.lastElementChild.textContent=state.toUpperCase();}
  el.title=reason;el.setAttribute("aria-label",`Website status: ${state}. ${reason}`);
}
const OUTCOME={new:"Successful, new information",unchanged:"Successful, no changes",failed:"Unsuccessful",incomplete:"Incomplete extraction",rate_limited:"Rate limited"};
function collection(s){
  if(s.collecting)return {tone:"info",label:"Updating",ok:s.status!=="error"&&!!s.lastSuccess&&!s.stale};
  if(!s.lastCheck)return {tone:"warn",label:"Not collected yet",ok:false};
  if(s.status==="error"&&s.rateLimitedBy)return {tone:"warn",label:"Rate limited",ok:false};
  if(s.status==="error"&&s.retryAt)return {tone:"warn",label:"Waiting for retry",ok:false};
  if(s.status==="error")return {tone:"warn",label:s.outcome==="incomplete"?"Incomplete":"Unsuccessful",ok:false};
  if(!s.lastSuccess||s.stale)return {tone:"warn",label:"Out of date",ok:false};
  if(s.skipped)return {tone:"info",label:"Partly read",ok:true};
  return {tone:"good",label:s.outcome==="new"?"New information":"No changes",ok:true};
}
// One notice at most.
function explain(s){
  if(s.rateLimitedBy==="provider")return s.dailyLimit?"The scraping service has used up its browser time for today.":"The scraping service has reached its current browser usage limit.";
  if(s.rateLimitedBy==="source")return "TXTFIRE asked for fewer requests.";
  if(s.status!=="error")return s.lastCheck?"No successful collection in the last few minutes.":"The collector has not run yet.";
  return s.outcome==="incomplete"?"The TXTFIRE page could not be read completely.":"The latest collection did not succeed.";
}
function notice(s,total){
  const c=collection(s);
  if(c.ok)return `<p class="updated"><i></i>Updated ${esc(when(s.lastSuccess))}${s.outcome==="unchanged"?" · no new changes":""}${s.skipped?` · ${+s.skipped} unreadable fragment${s.skipped>1?"s":""} skipped`:""}</p>`;
  const title=s.retryAt||s.rateLimitedBy?"Source collection temporarily paused":s.lastCheck?"Source collection is not up to date":"Waiting for the first collection";
  const kept=total?"Previously collected reports remain available.":"No reports are stored yet.";
  const l=s.limits;
  const details=[s.error&&`Error: ${s.error}`,l&&`Browsers open: ${l.activeSessions} of ${l.maxSessions}. New browsers allowed now: ${l.allowedNow}.`,s.failures&&`Failures in a row: ${s.failures}`,`Last attempt: ${when(s.lastCheck)}`,`Last successful collection: ${when(s.lastSuccess)}`].filter(Boolean);
  return `<div class="notice compact"><p><b>${esc(title)}</b></p><p>${esc(explain(s))} ${kept}</p>${s.retryAt?`<p>Next retry: ${esc(when(s.retryAt))}</p>`:""}${fold("why","<span>Technical details</span>",details.map(d=>`<p>${esc(d)}</p>`).join(""),{cls:"plain"})}</div>`;
}
function sourcePanel(s){
  const c=collection(s);
  return `<aside class="panel source-panel"><h2>Source collection</h2><p class="pill ${c.tone}">${esc(c.label)}</p><dl>
<dt>Last successful collection</dt><dd>${esc(when(s.lastSuccess))}</dd>
<dt>Last attempt</dt><dd>${esc(when(s.lastCheck))}</dd>
<dt>Last result</dt><dd>${esc(OUTCOME[s.outcome]||"—")}${s.skipped?`, ${+s.skipped} fragments unreadable`:""}</dd>
${s.retryAt?`<dt>Next retry</dt><dd>${esc(when(s.retryAt))}</dd>`:""}
<dt>Newest source report</dt><dd>${esc(s.newestSource?sourceTime(s.newestSource):"—")}</dd>
<dt>Schedule</dt><dd>Every ${+s.poll} seconds when limits allow (times in PHT)</dd></dl></aside>`;
}

/* ---------- pages ---------- */
const PAGES={
"/alerts":{title:"Alerts",view:"alerts",icon:"flame",note:"Every record still marked active, plus closed and unverified changes from the last 24 hours.",filters:["active","closed","unverified","all"],initial:"active"},
"/verification":{title:"Verification queue",view:"pending",icon:"pending",note:"TXTFIRE lists these for verification. They are not confirmed fires.",filters:[],initial:""},
"/history":{title:"History",view:"history",icon:"clock",note:"Closed and unverified records with their observed timelines, newest change first.",filters:["","closed","unverified","active","pending","all"],initial:""}};
const chipName=(f,path)=>f==="all"?(path==="/alerts"?"All recent":"All records"):f?FILTER[f]:"Closed and unverified";
const shown={};
let run=0,timer;

function countUp(){
  const still=matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelectorAll("[data-count]").forEach(el=>{
    const k=el.dataset.count,to=+el.dataset.to,from=shown[k]??0,t0=performance.now();
    shown[k]=to;
    if(still||from===to)return el.textContent=to;
    const step=t=>{const p=Math.max(0,Math.min((t-t0)/600,1));el.textContent=Math.round(from+(to-from)*p);if(p<1)requestAnimationFrame(step);};
    requestAnimationFrame(step);
  });
}
// Only replace a region when its content changed, so focus and animation survive polling.
function put(el,html){
  if(!el||el.last===html)return;
  const focus=el.contains(document.activeElement)?document.activeElement.closest("[data-fold]")?.dataset.fold:null;
  el.innerHTML=el.last=html;restore(el);countUp();
  if(focus)el.querySelector(`[data-fold="${CSS.escape(focus)}"] .fold-head`)?.focus({preventScroll:true});
}

// kind tells the difference between "the site answered with an error" and "nothing answered".
async function api(path){
  let res;
  try{res=await fetch(path,{cache:"no-store",signal:AbortSignal.timeout?.(12000)});}
  catch{throw Object.assign(new Error(),{kind:"offline"});}
  const data=await res.json().catch(()=>null);
  if(!res.ok||!data)throw Object.assign(new Error(),{status:res.status,kind:data?.error?"degraded":"offline"});
  return data;
}

function shell(path){
  const page=PAGES[path];
  if(!page)return `<div id="warn" role="status"></div><div id="body">${skeletons}</div>`;
  return `<header class="page-head ${page.view}"><span class="page-icon">${icon(page.icon)}</span><div><h1>${page.title}</h1><p>${page.note}</p></div></header>
<div class="tools"><label class="search">${icon("search")}<input type="search" maxlength="80" aria-label="Search location or status" placeholder="Search location or status"></label><div id="chips" class="chips"></div></div>
<div id="warn" role="status"></div><div id="body">${skeletons}</div>`;
}

async function render(){
  const me=++run,path=location.pathname,params=new URLSearchParams(location.search),stale=()=>me!==run;
  try{
    const {counts,system:s,site}=await api("/api/summary");
    if(stale())return;
    indicator(site.status,site.reason);
    const total=Object.values(counts).reduce((a,b)=>a+b,0),c=collection(s);
    if(path==="/"){
      const d=await api("/api/incidents?view=latest&group=1");
      if(stale())return;
      const stats=[["active","/alerts","Active"],["pending","/verification","For Verification"],["closed","/history?status=closed","Closed"]]
        .map(([k,h,name])=>`<a class="stat ${k}" href="${h}">${icon(k)}${s.lastSuccess||total?`<strong data-count="${k}" data-to="${+counts[k]}">${shown[k]??0}</strong>`:"<strong>—</strong>"}<span>${name}</span></a>`).join("");
      put($("#warn"),notice(s,total));
      put($("#body"),`<section class="hero"><div class="hero-text"><p class="eyebrow">Public-safety monitor · Philippines</p><h1>Fire Watch <b>PH</b></h1><p>Fire alerts as reported by TXTFIRE, organized by location and status.</p>
<div class="hero-pills"><span class="pill ${site.status==="online"?"good":"warn"}">Website: ${esc(site.status)}</span><span class="pill ${c.tone}">Source collection: ${esc(c.label)}</span></div></div><span aria-hidden="true" class="radar ${c.ok?"on":""}"><i></i><i></i><i></i></span></section>
<div class="stats">${stats}</div><p class="meta">Totals cover all stored records${counts.unverified?`, including ${+counts.unverified} unverified not shown above`:""}.</p>
<div class="split"><section><div class="section-head"><h2>Latest reports</h2><a href="/history?status=all">View all</a></div>${d.groups.length?feed(d.groups.slice(0,6)):empty("No source records stored yet.")}</section>${sourcePanel(s)}</div>`);
    }else if(PAGES[path]){
      const page=PAGES[path],status=params.get("status")??page.initial,text=params.get("q")||"",n=+params.get("page")||1;
      const link=o=>{const p=new URLSearchParams(Object.entries({status:params.get("status")||"",q:text,...o}).filter(e=>e[1]));return path+(p.size?"?"+p:"");};
      const view=path==="/history"&&!status?"past":page.view;
      const d=await api(`/api/incidents?${new URLSearchParams({view,status,q:text,page:n,group:path==="/alerts"?1:0})}`);
      if(stale())return;
      const input=$("input[type=search]");
      if(document.activeElement!==input)input.value=text;
      put($("#chips"),page.filters.map(f=>`<a class="chip ${f&&f!=="all"?f:""}" ${f===status?'aria-current="true"':""} href="${esc(link({status:f===page.initial?"":f,page:""}))}">${chipName(f,path)}</a>`).join(""));
      put($("#warn"),notice(s,total));
      const count=path==="/alerts"?d.groups.length:d.items.length;
      let list;
      if(!count)list=empty(text?"No records match your search. Try fewer words or another filter.":path==="/verification"?"No reports are waiting for verification.":"No records in this view.");
      else if(path==="/alerts")list=feed(d.groups);
      else if(path==="/verification")list=`<div class="grid-cards">${d.items.map(i=>card(i,{source:i.original_text,sourceKey:i.id})).join("")}</div>`;
      else{
        let day="",out="";
        for(const i of d.items){
          const next=dayOf(new Date(i.last_seen_at));
          if(next!==day){out+=`${day?"</div>":""}<h2 class="day">${esc(day=next)}</h2><div class="grid-cards">`;}
          out+=card(i,{timeline:true});
        }
        list=out+"</div>";
      }
      put($("#body"),`${list}<div class="pager">${n>1?`<a class="chip" href="${esc(link({page:n-1>1?n-1:""}))}">← Newer</a>`:""}${d.more?`<a class="chip" href="${esc(link({page:n+1}))}">Older →</a>`:""}</div>`);
    }else if(path.startsWith("/incident/")){
      const {item:i,observations:o}=await api("/api/incident?id="+encodeURIComponent(path.slice(10)));
      if(stale())return;
      put($("#warn"),notice(s,total));
      put($("#body"),`<p><a href="/history">← Back to history</a></p><div class="split"><section><h1 class="sr-only">Incident detail</h1>${card(i,{source:i.original_text,sourceKey:i.id})}<p class="meta">First observed: ${esc(when(i.first_seen_at))} · Category: ${esc(i.category)}</p><p class="meta">Source: ${SOURCE}</p></section><section><h2>Timeline</h2>${steps(o)}</section></div>`);
    }else if(path==="/settings"){
      put($("#warn"),"");
      const list=(cls,items)=>`<ol class="line">${items.map(t=>`<li class="${cls}"><div class="step">${t}</div></li>`).join("")}</ol>`;
      put($("#body"),`<header class="page-head"><span class="page-icon">${icon("info")}</span><div><h1>About</h1><p>Fire Watch PH makes publicly posted fire alerts easier to read. It does not dispatch responders or verify incidents.</p></div></header>
<div class="split even"><section class="panel"><h2>Source</h2><p>All incident information comes from ${SOURCE}.</p><h2>How collection works</h2>${list("unverified",["A browser reads the public TXTFIRE page on a schedule, and pauses when a usage limit is reached.","The latest 25 displayed updates are compared with stored records.","Changes are saved with the original text. Records are never removed because they leave the source.","These pages refresh every 15 seconds."])}</section>
<section class="panel"><h2>Status classification</h2>${[["active","A recognized alarm level, under control, smoke or a reported fire type."],["pending","The source says For Verification."],["closed","The source says Fire Out. Disappearing from the source never closes a record."],["unverified","Negative or false alarm, or wording we do not recognize."]].map(([k,t])=>`<div class="key">${badge(k,"false")}<p>${t}</p></div>`).join("")}
<h2>Website and collection status</h2><p>ONLINE, DEGRADED and OFFLINE describe Fire Watch PH itself. A failed TXTFIRE collection is shown separately.</p></section></div>
<section class="panel"><h2>Known limitations</h2>${fold("limits","<span>Read the limitations</span>","<ul><li>This is not an emergency service. In an emergency, call 911.</li><li>Reports may be late, incomplete or wrong at the source.</li><li>Updates are linked by identical location wording and a time window, so two incidents may be joined or one split.</li><li>Commas and capitalization in locations are added for reading. The original text is kept.</li><li>Long source rows can be cut off; unreadable fragments are skipped and counted.</li></ul>",{open:true,cls:"plain"})}<p>No accounts, cookies or tracking.</p></section>`);
    }else{put($("#warn"),"");put($("#body"),empty('<a href="/">Go to the home page</a>',"Page not found"));}
  }catch(e){
    if(stale())return;
    if(e.status===404){put($("#warn"),"");return put($("#body"),empty('<a href="/history">Open history</a>',"Record not found"));}
    const kind=e.kind||"degraded";
    indicator(kind,kind==="offline"?"Fire Watch PH cannot be reached from this device.":"Fire Watch PH is responding, but its database is unavailable.");
    put($("#warn"),`<p class="notice compact">${kind==="offline"?"Cannot reach Fire Watch PH.":"Stored reports are temporarily unavailable."} Retrying every 15 seconds.</p>`);
    // Keep what is already on screen; otherwise show an error state instead of loading placeholders.
    const body=$("#body");
    if(body&&!body.last)put(body,empty("Nothing has been loaded yet.","Could not load data"));
  }
}
function go(){
  const path=location.pathname,view=$("#view");
  document.querySelectorAll("nav a").forEach(a=>a.getAttribute("href")===path?a.setAttribute("aria-current","page"):a.removeAttribute("aria-current"));
  if(view.dataset.path!==path){
    view.dataset.path=path;view.innerHTML=shell(path);
    view.classList.remove("enter");void view.offsetWidth;view.classList.add("enter");
  }
  render();
}
addEventListener("click",e=>{
  const head=e.target.closest(".fold-head");
  if(head){
    const el=head.parentElement,open=!el.classList.contains("is-open");
    opened.set(el.dataset.fold,open);setFold(el,open);
    if(open&&el.dataset.timeline)loadTimeline(el);
    return;
  }
  const more=e.target.closest("[data-more]");
  if(more){
    const open=more.getAttribute("aria-expanded")!=="true";
    opened.set(more.dataset.more,open);setMore(more,open);return;
  }
  const a=e.target.closest("a");
  if(!a||a.origin!==location.origin||a.target||a.hash||e.button||e.metaKey||e.ctrlKey||e.shiftKey)return;
  e.preventDefault();
  const moved=a.pathname!==location.pathname;
  clearTimeout(timer);history.pushState(null,"",a.href);go();
  if(moved){scrollTo(0,0);$("#view").focus({preventScroll:true});}
});
addEventListener("input",e=>{
  if(e.target.type!=="search")return;
  clearTimeout(timer);
  timer=setTimeout(()=>{
    const p=new URLSearchParams(location.search);
    e.target.value?p.set("q",e.target.value):p.delete("q");p.delete("page");
    history.replaceState(null,"",location.pathname+(p.size?"?"+p:""));render();
  },250);
});
addEventListener("popstate",go);
addEventListener("offline",()=>indicator("offline","This device has no network connection."));
addEventListener("online",render);
document.addEventListener("visibilitychange",()=>{document.body.classList.toggle("paused",document.hidden);if(!document.hidden)render();});
go();setInterval(()=>{if(!document.hidden)render();},15000);
