const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const fmt=v=>v?new Date(v).toLocaleString("en-PH",{timeZone:"Asia/Manila",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}):"—";
const api=async p=>{const r=await fetch(p,{cache:"no-store"});if(!r.ok)throw Object.assign(new Error(),{status:r.status});return r.json();};
const LABEL={active:"Active",pending:"For Verification",closed:"Closed",unverified:"Unverified"};
const ICON={active:"▲",pending:"?",closed:"✓",unverified:"○"};
const OUT={new:"New updates collected",unchanged:"No new updates",failed:"Collection failed",incomplete:"Incomplete extraction"};
const SOURCE='<a href="https://txtfire.net/alerts-2/" rel="noopener" target="_blank">TXTFIRE</a>';
const badge=(c,status)=>`<span class="badge ${esc(c)}"><span aria-hidden="true">${ICON[c]||""}</span>${esc(LABEL[c])}${c==="unverified"&&!/negative|false/i.test(status)?" (needs review)":""}</span>`;
const card=i=>`<a class="card ${esc(i.classification)}" href="/incident/${esc(i.id)}">${badge(i.classification,i.current_status)}<h2>${esc(i.location)}</h2><q>${esc(i.current_status)}</q><dl><dt>Source time</dt><dd>${esc(i.source_timestamp||"not provided")}</dd><dt>Last change seen</dt><dd>${esc(fmt(i.last_seen_at))}</dd></dl></a>`;
const empty=t=>`<div class="empty"><h2>Nothing to show</h2><p>${t}</p></div>`;
const PAGES={"/alerts":["Alerts","alerts","Changes observed in the last 24 hours, excluding For Verification.",["active","closed","unverified"]],
"/verification":["For verification","pending","TXTFIRE lists these for verification. They are not confirmed fires.",[]],
"/history":["History","history","Every stored record, newest change first.",["active","pending","closed","unverified"]]};
const shown={};
let run=0,sys,timer;

// Count from the previously shown value to the new one.
function count(){
  const still=matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelectorAll("[data-count]").forEach(el=>{
    const k=el.dataset.count,to=+el.dataset.to,from=shown[k]??0,t0=performance.now();
    shown[k]=to;
    if(still||from===to)return el.textContent=to;
    const step=t=>{const p=Math.max(0,Math.min((t-t0)/600,1));el.textContent=Math.round(from+(to-from)*p);if(p<1)requestAnimationFrame(step);};
    requestAnimationFrame(step);
  });
}
function indicator(state){
  const el=$("#source");
  if(el.className!==state){el.className=state;el.textContent=state.toUpperCase();}
}
// Only replace a region when its content changed, so focus and animation survive polling.
function put(el,html){if(el&&el.last!==html){el.innerHTML=el.last=html;count();}}

function freshness(s){
  return `<dl><dt>Last successful collection</dt><dd>${esc(fmt(s.lastSuccess))}</dd><dt>Last attempt</dt><dd>${esc(fmt(s.lastCheck))}</dd><dt>Last result</dt><dd>${esc(OUT[s.outcome]||"—")}${s.skipped?`, ${+s.skipped} unreadable fragments skipped`:""}</dd><dt>Schedule</dt><dd>Every ${+s.poll} seconds (times in PHT)</dd></dl>`;
}
const warning=s=>(s.status==="error"?`<p class="notice">${esc(OUT[s.outcome]||"Collection failed")}. Records shown are from earlier collections.</p>`:"")+(s.stale?`<p class="notice">Data may be out of date. Last successful collection: ${esc(fmt(s.lastSuccess))}.</p>`:"");

function shell(path){
  const page=PAGES[path];
  if(!page)return '<div id="body"><div class="skeleton" aria-label="Loading"></div><div class="skeleton"></div></div>';
  const [title,,note,filters]=page;
  const head=path==="/verification"?`<div class="band"><h1>${title}</h1><p>${note}</p></div>`:`<h1>${title}</h1><p>${note}</p>`;
  return `${head}<div class="tools"><input type="search" maxlength="80" aria-label="Search location or status" placeholder="Search location or status"><span id="chips" class="tools"></span></div><div id="warn" role="status"></div><div id="body"><div class="skeleton" aria-label="Loading"></div></div>`;
}

async function render(){
  const me=++run,path=location.pathname,params=new URLSearchParams(location.search);
  try{
    const {counts,system:s}=await api("/api/summary");
    if(me!==run)return;
    sys=s;
    const busy=Date.parse(s.lastCheck)>(Date.parse(s.lastSuccess)||0)&&Date.now()-Date.parse(s.lastCheck)<9e4;
    indicator(s.status==="online"&&!s.stale?(busy?"updating":"online"):"offline");
    if(path==="/"){
      const d=await api("/api/incidents?view=latest");
      if(me!==run)return;
      const live=s.status==="online"&&!s.stale;
      const stats=[["active","/alerts?status=active"],["pending","/verification"],["closed","/history?status=closed"]].map(([k,h])=>`<a class="stat ${k}" href="${h}">${s.lastSuccess?`<strong data-count="${k}" data-to="${+counts[k]}">${shown[k]??0}</strong>`:"<strong>—</strong>"}${LABEL[k]}</a>`).join("");
      put($("#body"),`<section class="hero"><div><h1>Fire Watch PH</h1><p>Philippine fire alerts as reported by TXTFIRE.</p><p>${live?"Source collection is current.":"Source collection is not current."} Last success: ${esc(fmt(s.lastSuccess))}</p></div><span aria-hidden="true" class="radar ${live?"on":""}"></span></section>${warning(s)}<div class="stats">${stats}</div><p>Totals cover all stored records.</p><div class="split"><section><h2>Latest reports</h2><div class="grid-cards">${d.items.slice(0,6).map(card).join("")||empty("No source records stored yet.")}</div></section><aside class="panel"><h2>Collection status</h2>${freshness(s)}</aside></div>`);
    }else if(PAGES[path]){
      const [,view,,filters]=PAGES[path],status=params.get("status")||"",text=params.get("q")||"",page=+params.get("page")||1;
      const link=(o)=>{const p=new URLSearchParams(Object.entries({status,q:text,...o}).filter(e=>e[1]));return path+(p.size?"?"+p:"");};
      const d=await api(`/api/incidents?${new URLSearchParams({view,status,q:text,page})}`);
      if(me!==run)return;
      const input=$("input[type=search]");
      if(document.activeElement!==input)input.value=text;
      put($("#chips"),filters.length?["",...filters].map(f=>`<a class="chip" ${f===status?'aria-current="true"':""} href="${esc(link({status:f,page:""}))}">${f?LABEL[f]:"All"}</a>`).join(""):"");
      put($("#warn"),warning(s));
      let list;
      if(!d.items.length)list=empty(text||status?"No records match. Clear the search or choose All.":"No records in this view yet.");
      else if(path==="/history"){
        let day="";
        list='<div class="line">'+d.items.map(i=>{const next=fmt(i.last_seen_at).split(",")[0],h=next===day?"":`<h2>${esc(day=next)}</h2>`;return h+`<div class="${esc(i.classification)}">${card(i)}</div>`;}).join("")+"</div>";
      }else list=`<div class="grid-cards">${d.items.map(card).join("")}</div>`;
      put($("#body"),`${list}<div class="tools">${page>1?`<a class="chip" href="${esc(link({page:page-1}))}">Newer</a>`:""}${d.more?`<a class="chip" href="${esc(link({page:page+1}))}">Older</a>`:""}</div>`);
    }else if(path.startsWith("/incident/")){
      const {item:i,observations:o}=await api("/api/incident?id="+encodeURIComponent(path.slice(10)));
      if(me!==run)return;
      put($("#body"),`<p><a href="/history">Back to history</a></p>${warning(s)}<div class="split"><section class="card ${esc(i.classification)}">${badge(i.classification,i.current_status)}<h1>${esc(i.location)}</h1><q>${esc(i.current_status)}</q><dl><dt>Category</dt><dd>${esc(i.category)}</dd><dt>Source time</dt><dd>${esc(i.source_timestamp||"not provided")}</dd><dt>First observed</dt><dd>${esc(fmt(i.first_seen_at))}</dd><dt>Last change seen</dt><dd>${esc(fmt(i.last_seen_at))}</dd></dl></section><section><h2>Timeline</h2><ol class="line">${o.map(x=>`<li class="panel ${esc(x.classification)}">${badge(x.classification,x.status)}<p><b>${esc(x.status)}</b></p><p>Source time: ${esc(x.source_timestamp||"not provided")}. Observed: ${esc(fmt(x.observed_at))}</p><details><summary>Original source row (may list other places)</summary><p>${esc(x.raw_text)}</p></details></li>`).join("")}</ol><p>Source: ${SOURCE}</p></section></div>`);
    }else if(path==="/settings"){
      put($("#body"),`<h1>About</h1><p>All incident information comes from ${SOURCE}. Fire Watch PH does not dispatch responders or independently verify incidents.</p><h2>How a report reaches you</h2><ol class="line">${["The server checks TXTFIRE every minute.","Changes are stored; records are never removed because they leave the source.","These pages read stored data and refresh every 15 seconds."].map(t=>`<li class="panel unverified">${t}</li>`).join("")}</ol><h2>What the labels mean</h2><div class="grid-cards">${[["active","Alarm, under control, smoke or a reported fire type."],["pending","The source says For Verification."],["closed","The source says Fire Out."],["unverified","Negative or false alarm, or wording we do not recognise."]].map(([c,t])=>`<div class="card ${c}">${badge(c,"false")}<p>${t}</p></div>`).join("")}</div><p>Updates are linked by identical location wording and may be imperfect. No accounts, cookies or tracking.</p>`);
    }else put($("#body"),empty('Page not found. <a href="/">Go home</a>'));
  }catch(e){
    if(me!==run)return;
    if(e.status===404)return put($("#body"),empty('Record not found. <a href="/history">Open history</a>'));
    indicator("offline");
    const msg='<p class="notice">Could not load data. Retrying every 15 seconds.</p>';
    // Keep what is already on screen, and say that it is old.
    const body=$("#body");
    if(!body.last)put(body,msg);else if($("#warn"))put($("#warn"),msg);else if(!body.querySelector(".lost"))body.insertAdjacentHTML("afterbegin",`<div class="lost">${msg}</div>`),body.last="lost";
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
addEventListener("popstate",go);go();setInterval(()=>{if(!document.hidden)render();},15000);
