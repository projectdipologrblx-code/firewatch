const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const fmt=v=>v?new Date(v).toLocaleString("en-PH",{timeZone:"Asia/Manila",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}):"—";
const api=async p=>{const r=await fetch(p,{cache:"no-store"});if(!r.ok)throw Object.assign(new Error(),{status:r.status});return r.json();};
const LABEL={active:"Active",pending:"For Verification",closed:"Closed",unverified:"Unverified"};
const badge=i=>`<span class="badge ${esc(i.classification)}">${esc(LABEL[i.classification])} · ${esc(i.current_status??i.status)}${i.classification==="unverified"&&!/negative|false/i.test(i.current_status??i.status)?" (needs review)":""}</span>`;
const card=i=>`<a class="card ${esc(i.classification)}" href="/incident/${esc(i.id)}">${badge(i)}<h2>${esc(i.location)}</h2><p>Source time: ${esc(i.source_timestamp||"not provided")}<br>Last change observed: ${esc(fmt(i.last_seen_at))}</p></a>`;
const PAGES={"/alerts":["Alerts","alerts","Reports with a change observed in the last 24 hours, excluding For Verification."],
"/verification":["Verification","pending","Reports TXTFIRE lists For Verification. Not confirmed fires."],
"/history":["History","history","Every stored record. Nothing is removed when it leaves the source."]};
let run=0;

async function render(){
  const me=++run,path=location.pathname,page=+new URLSearchParams(location.search).get("page")||1;
  document.querySelectorAll("nav a").forEach(a=>a.getAttribute("href")===path?a.setAttribute("aria-current","page"):a.removeAttribute("aria-current"));
  const show=h=>{if(me===run)$("#view").innerHTML=h;};
  const list=(d,empty)=>d.items.length?d.items.map(card).join(""):`<p class="empty">${empty}</p>`;
  try{
    const {counts,system:s}=await api("/api/summary");
    const state=s.status==="error"?"Source unavailable":s.status!=="online"?"Waiting for source":s.stale?"Data stale":"Source online";
    $("#source").textContent=state;$("#source").className=state==="Source online"?"ok":"warn";
    const OUT={new:"New updates collected",unchanged:"No new updates",failed:"Collection failed",incomplete:"Incomplete extraction"};
    const warn=(s.status==="error"?`<p class="notice">${esc(OUT[s.outcome]||"Collection failed")}. Records shown are from earlier collections.</p>`:"")+(s.stale?`<p class="notice">Data may be out of date. Last successful check: ${esc(fmt(s.lastSuccess))}.</p>`:"");
    if(path==="/"){
      const d=await api("/api/incidents?view=latest");
      show(`<h1>Dashboard</h1>${warn}<div class="stats">${[["active","/alerts"],["pending","/verification"],["closed","/history"]].map(([k,h])=>`<a class="${k}" href="${h}"><strong>${s.lastSuccess?+counts[k]:"—"}</strong>${LABEL[k]}</a>`).join("")}</div>
<p>Last successful check: ${esc(fmt(s.lastSuccess))}<br>Last attempt: ${esc(fmt(s.lastCheck))}<br>Last result: ${esc(OUT[s.outcome]||"—")}${s.skipped?`, ${+s.skipped} unreadable fragments skipped`:""}<br>Source polled every ${+s.poll} seconds (PHT)</p><h2>Latest alerts</h2>${list({items:d.items.slice(0,5)},"No source records stored yet.")}`);
    }else if(PAGES[path]){
      const [title,view,note]=PAGES[path],d=await api(`/api/incidents?view=${view}&page=${page}`);
      show(`<h1>${title}</h1><p>${note}</p>${warn}${list(d,"No records to show.")}<div class="pager">${page>1?`<a href="${path}?page=${page-1}">← Newer</a>`:""}${d.more?`<a href="${path}?page=${page+1}">Older →</a>`:""}</div>`);
    }else if(path.startsWith("/incident/")){
      const {item:i,observations:o}=await api("/api/incident?id="+encodeURIComponent(path.slice(10)));
      show(`<h1>${esc(i.location)}</h1>${badge(i)}${warn}<p>First observed: ${esc(fmt(i.first_seen_at))}<br>Source time: ${esc(i.source_timestamp||"not provided")}<br>Category: ${esc(i.category)}</p><h2>Observations</h2>${o.map(x=>`<article class="card ${esc(x.classification)}">${badge({...x,current_status:x.status})}<p>${esc(x.source_timestamp||fmt(x.observed_at))}</p><p>${esc(x.raw_text)}</p></article>`).join("")}<p><a href="https://txtfire.net/alerts-2/" rel="noopener" target="_blank">View source: TXTFIRE</a></p>`);
    }else if(path==="/settings"){
      show(`<h1>About</h1><p>All incident information comes from <a href="https://txtfire.net/alerts-2/" rel="noopener" target="_blank">TXTFIRE</a>.</p><p>The server checks the source every minute and stores changes. These pages read stored data and refresh every 15 seconds; browsing never polls TXTFIRE.</p><p>Fire Watch PH is for monitoring only. It does not dispatch responders or independently verify incidents.</p><p>Linking of status updates is based on identical location wording and may be imperfect. No accounts, cookies or tracking.</p>`);
    }else show(`<h1>Page not found</h1><p><a href="/">Go home</a></p>`);
  }catch(e){
    if(e.status===404)return show(`<h1>Record not found</h1><p><a href="/history">Open history</a></p>`);
    if(me!==run)return;
    $("#source").textContent="App data unavailable";$("#source").className="warn";
    if($("#view").dataset.path!==path)show(`<p class="notice">Could not load data. Retrying automatically.</p>`);
    return;
  }
  if(me===run)$("#view").dataset.path=path;
}
const go=()=>{$("#view").innerHTML='<p class="empty">Loading…</p>';delete $("#view").dataset.path;render();};
addEventListener("click",e=>{
  const a=e.target.closest("a");
  if(!a||a.origin!==location.origin||a.target||e.button||e.metaKey||e.ctrlKey||e.shiftKey)return;
  e.preventDefault();history.pushState(null,"",a.href);scrollTo(0,0);go();$("#view").focus({preventScroll:true});
});
addEventListener("popstate",go);go();setInterval(()=>{if(!document.hidden)render();},15000);
