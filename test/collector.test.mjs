import {test} from "node:test";
import assert from "node:assert";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {pollSource,api} from "../src/index.js";
import {scrapeRows} from "../src/scraper.js";
import {acquireLock,backoffMs,nextRetry,retryAfterMs,rateLimit,appendRun} from "../src/collector.js";

// SIMULATED provider and D1: these tests never contact Cloudflare Browser Run or TXTFIRE.
const ROWS=[{time:"2027-01-01 00:56:22",type:"MANILA",alert:"Fire Alert!->Namayan Mandaluyong : Rubbish Fire"}];
const LIMIT="Unable to create new browser: code: 429: message: Rate limit exceeded";
function setup(){
  const db=new DatabaseSync(":memory:");db.exec(readFileSync("schema.sql","utf8"));
  const stmt=(sql,a=[])=>({bind:(...x)=>stmt(sql,x),first:async()=>db.prepare(sql).get(...a)??null,all:async()=>({results:db.prepare(sql).all(...a)}),run:async()=>({meta:{changes:Number(db.prepare(sql).run(...a).changes)}})});
  const env={SOURCE_URL:"https://example.test/",BROWSER:{},DB:{prepare:stmt,batch:async l=>{for(const s of l)await s.run();}}};
  const state=k=>db.prepare("SELECT value FROM system_state WHERE key=?").get(k)?.value;
  const expire=()=>db.prepare("UPDATE system_state SET value='' WHERE key='retry_after'").run();
  const summary=async()=>(await api(new URL("http://x/api/summary"),env)).json();
  return {db,env,state,expire,summary};
}
function provider({gotoStatus=200,acquireError,open=[]}={}){
  const calls={acquire:0,connect:0,close:0};
  const page={setRequestInterception:async()=>{},on(){},goto:async()=>({ok:()=>gotoStatus===200,status:()=>gotoStatus,headers:()=>({"retry-after":"600"})}),
    evaluate:async f=>f.name==="readRows"?ROWS:1};
  return {calls,
    acquire:async()=>{calls.acquire++;if(acquireError)throw new Error(acquireError);return {sessionId:"s1"};},
    connect:async()=>{calls.connect++;return {newPage:async()=>page,close:async()=>{calls.close++;}};},
    sessions:async()=>open,
    limits:async()=>({activeSessions:[],maxConcurrentSessions:3,allowedBrowserAcquisitions:0,timeUntilNextAllowedBrowserAcquisition:20000})};
}
const using=lib=>(env,ctx)=>scrapeRows(env,ctx,lib);

test("1+3 one browser is created, closed and its record cleared",async()=>{
  const {env,state}=setup(),lib=provider();
  await pollSource(env,using(lib));
  assert.deepEqual(lib.calls,{acquire:1,connect:1,close:1});
  assert.equal(state("browser_session"),"");
});
test("2 a recorded leftover session is reused; an expired one is replaced",async()=>{
  for(const [open,acquired] of [[[{sessionId:"old"}],0],[[],1]]){
    const {env,db}=setup(),lib=provider({open});
    db.prepare("INSERT INTO system_state VALUES('browser_session','old','')").run();
    await pollSource(env,using(lib));
    assert.equal(lib.calls.acquire,acquired);assert.equal(lib.calls.close,1);
  }
});
test("3 browser is closed after a failed page load, and source Retry-After is honoured",async()=>{
  const {env,state}=setup(),lib=provider({gotoStatus:429});
  await assert.rejects(pollSource(env,using(lib)));
  assert.equal(lib.calls.close,1);
  assert.equal(state("rate_limited_by"),"source");
  assert.ok(Date.parse(state("retry_after"))-Date.now()>=600_000);
});
test("4 repeated 429s start no browser during cooldown, and the delay grows",async()=>{
  const {env,state,expire,summary}=setup(),lib=provider({acquireError:LIMIT}),waits=[];
  for(let i=0;i<4;i++){
    await assert.rejects(pollSource(env,using(lib)));
    waits.push(Date.parse(state("retry_after"))-Date.now());
    assert.equal((await pollSource(env,using(lib))).reason,"cooldown");
    expire();
  }
  assert.equal(lib.calls.acquire,4);
  assert.ok(waits[3]>waits[1]&&waits[3]>=8*60_000,String(waits));
  const d=await summary();
  assert.equal(d.system.rateLimitedBy,"provider");
  assert.equal(d.system.limits.waitMs,20000);
  assert.equal(d.site.status,"online");
});
test("5+6 Retry-After parsing, backoff, jitter and daily reset",()=>{
  const now=Date.parse("2027-01-01T05:00:00Z");
  assert.equal(retryAfterMs("120",now),120_000);
  assert.equal(retryAfterMs("Fri, 01 Jan 2027 07:00:00 GMT",now),72e5);
  assert.equal(retryAfterMs(undefined,now),0);
  assert.deepEqual([1,2,3,4,10].map(n=>backoffMs(n,0,()=>0)/60_000),[1,2,4,8,60]);
  assert.equal(backoffMs(1,0,()=>1),72_000);
  assert.equal(backoffMs(1,72e5,()=>0),72e5);
  const daily=new Error("Unable to create new browser: code: 429: message: Browser time limit exceeded for today");
  assert.equal(rateLimit(daily).daily,true);
  assert.equal(new Date(nextRetry(daily,1,now,()=>0)).toISOString(),"2027-01-02T00:00:00.000Z");
  assert.equal(nextRetry(new Error("boom"),2,now),0);
  assert.ok(nextRetry(new Error("boom"),9,now)-now<=16*60_000);
});
test("7 overlapping runs start only one browser",async()=>{
  const {env}=setup(),lib=provider();
  const results=await Promise.all([pollSource(env,using(lib)),pollSource(env,using(lib))]);
  assert.equal(lib.calls.acquire,1);
  assert.equal(results.filter(r=>r.reason==="locked").length,1);
});
test("8 an expired lock from an interrupted run is recovered",async()=>{
  const {env,state}=setup();
  await acquireLock(env,Date.now()-10*60_000); // never released
  await pollSource(env,using(provider()));
  assert.match(state("run_log"),/recovered interrupted run/);
  assert.equal(state("collect_lock"),"");
});
test("9+10 failures keep stored data; recovery clears the cooldown",async()=>{
  const {env,state,expire,db,summary}=setup();
  const count=()=>db.prepare("SELECT COUNT(*) n FROM observations").get().n;
  await pollSource(env,using(provider()));
  const success=state("last_success_at");
  await assert.rejects(pollSource(env,using(provider({acquireError:LIMIT}))));
  assert.equal(count(),1);assert.equal(state("last_success_at"),success);
  expire();
  await pollSource(env,using(provider()));
  const {system}=await summary();
  assert.equal(system.status,"online");assert.equal(system.retryAt,null);assert.equal(system.rateLimitedBy,null);assert.equal(system.failures,0);
});
test("run log stays bounded",()=>{
  let log="";for(let i=0;i<50;i++)log=appendRun(log,{i});
  assert.equal(JSON.parse(log).length,20);
});
