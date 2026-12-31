import {parseSourceHtml,frameUrls} from "./parser.js";

const now=()=>new Date().toISOString();
const json=(d,status=200)=>new Response(JSON.stringify(d),{status,headers:{"content-type":"application/json","cache-control":"no-store","x-content-type-options":"nosniff"}});
const q=(env,sql,...a)=>env.DB.prepare(sql).bind(...a);
const put=(env,k,v)=>q(env,"INSERT INTO system_state VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at",k,String(v),now()).run();
const allState=async env=>Object.fromEntries((await q(env,"SELECT key,value FROM system_state").all()).results.map(r=>[r.key,r.value]));
const UA={"user-agent":"FireWatchPH/0.2 (+source-monitoring)"};
const get=(url,h={})=>fetch(url,{headers:{...UA,...h},signal:AbortSignal.timeout(20000)});
// Same wording, still open, within 6 h of source time: treated as the same incident (heuristic).
const GAP=6*36e5;
const time=t=>t?Date.parse(t.replace(" ","T")+"+08:00"):NaN;

async function save(env,item){
  const fp=`${item.sourceKey}|${item.status.toLowerCase()}|${item.sourceTimestamp||""}`;
  if(await q(env,"SELECT 1 FROM observations WHERE fingerprint=?",fp).first())return 0;
  const {results}=await q(env,"SELECT * FROM incidents WHERE source_key=? ORDER BY last_seen_at DESC,rowid DESC LIMIT 5",item.sourceKey).all();
  let inc;
  for(const r of results){
    const seen=(await q(env,"SELECT status,source_timestamp FROM observations WHERE incident_id=?",r.id).all()).results;
    const near=seen.some(o=>Math.abs(time(o.source_timestamp)-time(item.sourceTimestamp))<=GAP);
    if(!near)continue;
    // repeated wording in a later bundled row is not a new event
    if(seen.some(o=>o.status.toLowerCase()===item.status.toLowerCase()))return 0;
    if(r.classification==="active"||r.classification==="pending"){inc=r;break;}
  }
  const at=now(),id=inc?.id||`fw-${crypto.randomUUID()}`,closed=item.classification==="closed"?at:null;
  const write=inc
    ?q(env,"UPDATE incidents SET current_status=?,classification=?,last_seen_at=?,updated_at=?,closed_at=? WHERE id=?",item.status,item.classification,at,at,closed,id)
    :q(env,"INSERT INTO incidents(id,source_key,source_url,source_timestamp,location,category,current_status,classification,original_text,first_seen_at,last_seen_at,closed_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",id,item.sourceKey,item.sourceUrl,item.sourceTimestamp,item.location,item.category,item.status,item.classification,item.rawText,at,at,closed,at);
  await env.DB.batch([write,q(env,"INSERT INTO observations VALUES(?,?,?,?,?,?,?,?,?,?)",crypto.randomUUID(),id,item.sourceKey,item.sourceTimestamp,item.status,item.classification,item.rawText,item.sourceUrl,at,fp)]);
  return 1;
}

export async function pollSource(env){
  const s=await allState(env),url=env.SOURCE_URL||"https://txtfire.net/alerts-2/";
  if(Date.parse(s.retry_after)>Date.now())return {skipped:true};
  await put(env,"last_check_at",now());
  try{
    const h={};
    if(s.etag)h["if-none-match"]=s.etag;
    if(s.last_modified)h["if-modified-since"]=s.last_modified;
    const res=await get(url,h);
    let count=0;
    if(res.status!==304){
      if(res.status===429||res.status===503){
        const r=res.headers.get("retry-after"),ms=+r?+r*1000:Date.parse(r)-Date.now();
        await put(env,"retry_after",new Date(Date.now()+Math.min(ms>0?ms:3e5,36e5)).toISOString());
      }
      if(!res.ok)throw new Error(`Source returned HTTP ${res.status}`);
      const html=await res.text();
      let items=parseSourceHtml(html,url);
      const direct=items.length>0;
      for(const f of direct?[]:frameUrls(html,url)){
        const r=await get(f);
        if(r.ok&&(items=parseSourceHtml(await r.text(),f)).length)break;
      }
      if(!items.length)throw new Error("No recognizable fire alert rows; previous data preserved");
      for(const item of items)count+=await save(env,item);
      // validators of a wrapper page say nothing about framed content
      await put(env,"etag",direct?res.headers.get("etag")||"":"");
      await put(env,"last_modified",direct?res.headers.get("last-modified")||"":"");
    }
    await put(env,"last_success_at",now());
    await put(env,"source_status","online");
    await put(env,"last_error","");
    return {count};
  }catch(e){
    await put(env,"source_status","error");
    await put(env,"last_error",String(e.message||e).slice(0,200));
    throw e;
  }
}

const VIEWS={latest:"1",alerts:"classification IN ('active','closed','unverified') AND last_seen_at>=?",pending:"classification='pending'",history:"1"};

export async function api(url,env){
  const p=url.pathname;
  if(p==="/api/summary"){
    const s=await allState(env),counts={active:0,pending:0,closed:0,unverified:0};
    for(const r of (await q(env,"SELECT classification c,COUNT(*) n FROM incidents GROUP BY 1").all()).results)counts[r.c]=r.n;
    const poll=+env.POLL_INTERVAL_SECONDS||60;
    return json({counts,system:{status:s.source_status||"never_checked",lastCheck:s.last_check_at,lastSuccess:s.last_success_at,error:s.last_error,poll,
      stale:!s.last_success_at||Date.now()-Date.parse(s.last_success_at)>poll*5000}});
  }
  if(p==="/api/incidents"){
    const view=url.searchParams.get("view"),where=Object.hasOwn(VIEWS,view)?VIEWS[view]:VIEWS.latest;
    const page=Math.min(Math.max(parseInt(url.searchParams.get("page"))||1,1),1000);
    // "currently relevant" alerts: observed within the last 24 h
    const args=where.includes("?")?[new Date(Date.now()-864e5).toISOString()]:[];
    const {results}=await q(env,`SELECT * FROM incidents WHERE ${where} ORDER BY last_seen_at DESC,rowid DESC LIMIT 21 OFFSET ?`,...args,(page-1)*20).all();
    return json({items:results.slice(0,20),page,more:results.length>20});
  }
  if(p==="/api/incident"){
    const id=url.searchParams.get("id")||"";
    const item=await q(env,"SELECT * FROM incidents WHERE id=?",id).first();
    if(!item)return json({error:"Not found"},404);
    const {results}=await q(env,"SELECT * FROM observations WHERE incident_id=? ORDER BY observed_at,rowid LIMIT 100",id).all();
    return json({item,observations:results});
  }
  return json({error:"Not found"},404);
}

export default {
  async scheduled(c,env,ctx){ctx.waitUntil(pollSource(env).catch(e=>console.error(e.message)));},
  async fetch(req,env){
    const url=new URL(req.url);
    if(!url.pathname.startsWith("/api/"))return env.ASSETS.fetch(req);
    if(req.method!=="GET")return json({error:"Method not allowed"},405);
    try{return await api(url,env);}catch{return json({error:"Data temporarily unavailable"},503);}
  }
};
