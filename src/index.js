import {parseRows} from "./parser.js";
import {present,formatStatus} from "./format.js";
import {acquireLock,releaseLock,rateLimit,nextRetry,appendRun} from "./collector.js";

const now=()=>new Date().toISOString();
const json=(d,status=200)=>new Response(JSON.stringify(d),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"}});
const q=(env,sql,...a)=>env.DB.prepare(sql).bind(...a);
const put=(env,k,v)=>q(env,"INSERT INTO system_state VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at",k,String(v),now()).run();
const allState=async env=>Object.fromEntries((await q(env,"SELECT key,value FROM system_state").all()).results.map(r=>[r.key,r.value]));
// Same wording, still open, within 6 h of source time: treated as the same incident (heuristic).
const GAP=6*36e5;
const time=t=>t?Date.parse(t.replace(" ","T")+"+08:00"):NaN;

async function save(env,item){
  const fp=`${item.sourceKey}|${item.status.toLowerCase()}|${item.sourceTimestamp||""}`;
  const known=await q(env,"SELECT incident_id FROM observations WHERE fingerprint=?",fp).first();
  if(known)return {added:0,id:known.incident_id};
  const {results}=await q(env,"SELECT * FROM incidents WHERE source_key=? ORDER BY last_seen_at DESC,rowid DESC LIMIT 5",item.sourceKey).all();
  let inc;
  for(const r of results){
    const seen=(await q(env,"SELECT status,source_timestamp FROM observations WHERE incident_id=?",r.id).all()).results;
    const near=seen.some(o=>Math.abs(time(o.source_timestamp)-time(item.sourceTimestamp))<=GAP);
    if(!near)continue;
    // repeated wording in a later bundled row is not a new event
    if(seen.some(o=>o.status.toLowerCase()===item.status.toLowerCase()))return {added:0,id:r.id};
    if(r.classification==="active"||r.classification==="pending"){inc=r;break;}
  }
  const at=now(),id=inc?.id||`fw-${crypto.randomUUID()}`,closed=item.classification==="closed"?at:null;
  const write=inc
    ?q(env,"UPDATE incidents SET current_status=?,classification=?,last_seen_at=?,updated_at=?,closed_at=? WHERE id=?",item.status,item.classification,at,at,closed,id)
    :q(env,"INSERT INTO incidents(id,source_key,source_url,source_timestamp,location,category,current_status,classification,original_text,first_seen_at,last_seen_at,closed_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",id,item.sourceKey,item.sourceUrl,item.sourceTimestamp,item.location,item.category,item.status,item.classification,item.rawText,at,at,closed,at);
  await env.DB.batch([write,q(env,"INSERT INTO observations VALUES(?,?,?,?,?,?,?,?,?,?)",crypto.randomUUID(),id,item.sourceKey,item.sourceTimestamp,item.status,item.classification,item.rawText,item.sourceUrl,at,fp)]);
  return {added:1,id};
}

const hex=async v=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v)))].map(b=>b.toString(16).padStart(2,"0")).join("");

// Remembers which incidents each source row listed. Only rows not seen before are written.
async function saveAlerts(env,alerts,ids){
  if(!alerts.length)return;
  const keyed=new Map();
  for(const a of alerts)keyed.set(await hex(`${a.sourceTimestamp||""}|${a.rawText}`),a);
  const keys=[...keyed.keys()];
  const have=new Set((await q(env,`SELECT id FROM alerts WHERE id IN (${keys.map(()=>"?")})`,...keys).all()).results.map(r=>r.id));
  for(const [key,a] of keyed){
    if(have.has(key))continue;
    await env.DB.batch([
      q(env,"INSERT OR IGNORE INTO alerts VALUES(?,?,?,?,?)",key,a.sourceTimestamp,a.rawText,a.unreadable,now()),
      ...a.items.map((i,n)=>q(env,"INSERT OR IGNORE INTO alert_items VALUES(?,?,?,?,?)",key,n,ids.get(i),i.location,i.status))
    ]);
  }
}

const browserScrape=async(env,ctx)=>(await import("./scraper.js")).scrapeRows(env,ctx);

export async function pollSource(env,scrape=browserScrape){
  const lock=await acquireLock(env);
  if(!lock)return {skipped:true,reason:"locked"};
  try{return await collect(env,scrape,lock.interrupted);}
  finally{await releaseLock(env,lock.token);}
}

async function collect(env,scrape,interrupted){
  const s=await allState(env),started=Date.now();
  if(Date.parse(s.retry_after)>started)return {skipped:true,reason:"cooldown"};
  // The cron runs every minute; a longer POLL_INTERVAL_SECONDS thins out browser launches.
  const interval=+env.POLL_INTERVAL_SECONDS||60;
  if(interval>60&&started-Date.parse(s.last_check_at)<(interval-30)*1000)return {skipped:true,reason:"interval"};
  const report={at:now(),browser:"none",launchAttempted:false,reuseAttempted:false,cleanup:interrupted?["recovered interrupted run"]:[]};
  const session={id:s.browser_session||"",async save(id){this.id=id;await put(env,"browser_session",id);}};
  const finish=async(outcome,extra)=>{
    const entry={...report,...extra,outcome,done:now(),ms:Date.now()-started};
    await put(env,"last_outcome",outcome);
    await put(env,"last_completed_at",entry.done);
    await put(env,"run_log",appendRun(s.run_log,entry));
    console.log(JSON.stringify({collection:entry}));
  };
  await put(env,"last_check_at",report.at);
  try{
    const {items,skipped,alerts}=parseRows(await scrape(env,{session,report}));
    if(!items.length)throw Object.assign(new Error("No recognizable fire alerts; previous data preserved"),{incomplete:true});
    let count=0;
    const ids=new Map();
    for(const item of items){
      const r=await save(env,{...item,sourceUrl:env.SOURCE_URL});
      count+=r.added;ids.set(item,r.id);
    }
    // Grouping is presentation only, so it must never fail a collection.
    try{await saveAlerts(env,alerts,ids);}catch(e){console.warn("Alert grouping not saved:",e.message);}
    await put(env,"last_success_at",now());
    await put(env,"source_status","online");
    await put(env,"skipped_fragments",skipped);
    for(const key of ["last_error","retry_after","rate_limited_by","rate_limit_daily","provider_limits"])await put(env,key,"");
    await put(env,"failures",0);
    await finish(count?"new":"unchanged");
    return {count,skipped};
  }catch(e){
    const failures=(+s.failures||0)+1,limit=rateLimit(e),at=nextRetry(e,failures),error=String(e.message||e).slice(0,200);
    const retryAt=at?new Date(at).toISOString():"";
    await put(env,"failures",failures);
    await put(env,"retry_after",retryAt);
    await put(env,"rate_limited_by",limit?.by||"");
    await put(env,"rate_limit_daily",limit?.daily?1:"");
    await put(env,"provider_limits",e.limits?JSON.stringify(e.limits):"");
    await put(env,"source_status","error");
    await put(env,"last_error",error);
    await finish(limit?"rate_limited":e.incomplete?"incomplete":"failed",{error,retryAt,limits:e.limits});
    throw e;
  }
}

const VIEWS={latest:"1",
  alerts:"(classification='active' OR (classification IN ('closed','unverified') AND last_seen_at>=?))",
  pending:"classification='pending'",history:"1",past:"classification IN ('closed','unverified')"};
const CLASSES=["active","pending","closed","unverified"];

// The website's own health. Source (TXTFIRE) failures never change it.
function siteStatus(s){
  // The cron heartbeat keeps a long cooldown from looking like a stopped collector.
  const last=Date.parse(s.last_cron_at||s.last_check_at),waiting=!s.last_cron_at&&Date.parse(s.retry_after)>Date.now();
  if(last&&Date.now()-last>6e5&&!waiting)return {status:"degraded",reason:"The scheduled collector has not run for over 10 minutes."};
  return {status:"online",reason:""};
}

// Adds the source rows each incident came from, in two queries. Returns null if the tables are not there yet.
async function group(env,incidents){
  if(!incidents.length)return [];
  const marks=l=>l.map(()=>"?").join();
  try{
    const ids=incidents.map(i=>i.id),latest=new Map();
    for(const r of (await q(env,`SELECT x.incident_id,a.* FROM alert_items x JOIN alerts a ON a.id=x.alert_id WHERE x.incident_id IN (${marks(ids)}) ORDER BY a.source_timestamp DESC,a.first_seen_at DESC`,...ids).all()).results)
      if(!latest.has(r.incident_id))latest.set(r.incident_id,r);
    const alertIds=[...new Set([...latest.values()].map(a=>a.id))],members=new Map();
    if(alertIds.length)for(const r of (await q(env,`SELECT x.alert_id,x.status reported_status,i.* FROM alert_items x JOIN incidents i ON i.id=x.incident_id WHERE x.alert_id IN (${marks(alertIds)}) ORDER BY x.position`,...alertIds).all()).results){
      if(!members.has(r.alert_id))members.set(r.alert_id,new Map());
      members.get(r.alert_id).set(r.id,r);
    }
    const groups=[],shown=new Set();
    for(const i of incidents){
      if(shown.has(i.id))continue;
      const a=latest.get(i.id);
      if(!a){shown.add(i.id);groups.push({id:i.id,items:[present(i)],unreadable:0});continue;}
      const items=[...members.get(a.id).values()];
      items.forEach(r=>shown.add(r.id));
      groups.push({id:a.id,source_timestamp:a.source_timestamp,raw_text:a.raw_text,unreadable:a.unreadable,
        items:items.map(r=>({...present(r),reported_display:formatStatus(r.reported_status)}))});
    }
    return groups;
  }catch(e){
    if(!/no such table/i.test(e.message))throw e;
    return null;
  }
}

export async function api(url,env){
  const p=url.pathname;
  if(p==="/api/summary"){
    const s=await allState(env),counts={active:0,pending:0,closed:0,unverified:0};
    for(const r of (await q(env,"SELECT classification c,COUNT(*) n FROM incidents GROUP BY 1").all()).results)counts[r.c]=r.n;
    const newest=await q(env,"SELECT MAX(source_timestamp) t FROM observations").first();
    const poll=+env.POLL_INTERVAL_SECONDS||60;
    return json({counts,site:siteStatus(s),system:{status:s.source_status||"never_checked",lastCheck:s.last_check_at,lastSuccess:s.last_success_at,error:s.last_error,outcome:s.last_outcome,skipped:+s.skipped_fragments||0,poll,newestSource:newest?.t||null,
      stale:!s.last_success_at||Date.now()-Date.parse(s.last_success_at)>poll*5000,
      collecting:String(s.collect_lock||"")>now()&&String(s.last_check_at||"")>String(s.last_completed_at||""),
      retryAt:Date.parse(s.retry_after)>Date.now()?s.retry_after:null,
      rateLimitedBy:s.rate_limited_by||null,dailyLimit:!!s.rate_limit_daily,failures:+s.failures||0,
      limits:s.provider_limits?JSON.parse(s.provider_limits):null}});
  }
  if(p==="/api/incidents"){
    const view=url.searchParams.get("view"),where=Object.hasOwn(VIEWS,view)?VIEWS[view]:VIEWS.latest;
    const page=Math.min(Math.max(parseInt(url.searchParams.get("page"))||1,1),1000);
    // Closed and unverified records stay on the Alerts page for 24 h; active ones stay until the source changes them.
    const args=where.includes("?")?[new Date(Date.now()-864e5).toISOString()]:[];
    let filter=where;
    const status=url.searchParams.get("status");
    if(CLASSES.includes(status)){filter+=" AND classification=?";args.push(status);}
    // Word by word, ignoring commas and periods, so formatted names match the source wording.
    const words=(url.searchParams.get("q")||"").slice(0,80).split(/[\s,.]+/).filter(Boolean).slice(0,6);
    for(const w of words){
      const like=`%${w.replace(/[\\%_]/g,"\\$&")}%`;
      filter+=" AND (location LIKE ? ESCAPE '\\' OR current_status LIKE ? ESCAPE '\\')";args.push(like,like);
    }
    const {results}=await q(env,`SELECT * FROM incidents WHERE ${filter} ORDER BY last_seen_at DESC,rowid DESC LIMIT 21 OFFSET ?`,...args,(page-1)*20).all();
    const rows=results.slice(0,20),more=results.length>20;
    if(url.searchParams.get("group")==="1"){
      const groups=await group(env,rows);
      return json({groups:groups||rows.map(i=>({id:i.id,items:[present(i)],unreadable:0})),page,more});
    }
    return json({items:rows.map(present),page,more});
  }
  if(p==="/api/incident"){
    const id=url.searchParams.get("id")||"";
    const item=await q(env,"SELECT * FROM incidents WHERE id=?",id).first();
    if(!item)return json({error:"Not found"},404);
    const {results}=await q(env,"SELECT * FROM observations WHERE incident_id=? ORDER BY observed_at,rowid LIMIT 100",id).all();
    return json({item:present(item),observations:results.map(o=>({...o,status_display:formatStatus(o.status)}))});
  }
  return json({error:"Not found"},404);
}

export default {
  async scheduled(c,env,ctx){ctx.waitUntil(put(env,"last_cron_at",now()).then(()=>pollSource(env)).catch(e=>console.error(e.message)));},
  async fetch(req,env){
    const url=new URL(req.url);
    if(!url.pathname.startsWith("/api/"))return env.ASSETS.fetch(req);
    if(req.method!=="GET")return json({error:"Method not allowed"},405);
    try{return await api(url,env);}catch{return json({error:"Data temporarily unavailable"},503);}
  }
};
