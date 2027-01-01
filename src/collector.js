// Coordination for the scheduled collector: one run at a time, cooldowns after failures and a
// bounded run log. Everything lives in the existing system_state table (no schema change).
const MIN=60_000,HOUR=36e5,DAY=864e5;
export const LOCK_MS=3*MIN; // longer than the 50 s scrape deadline plus the D1 writes
const RUNS_KEPT=20;
const iso=t=>new Date(t).toISOString();

// Atomic in D1: the row is only taken over when it is free ('') or its expiry has passed.
export async function acquireLock(env,now=Date.now()){
  const old=await env.DB.prepare("SELECT value FROM system_state WHERE key='collect_lock'").bind().first();
  const token=`${iso(now+LOCK_MS)}|${crypto.randomUUID()}`;
  const r=await env.DB.prepare("INSERT INTO system_state VALUES('collect_lock',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at WHERE system_state.value<?").bind(token,iso(now),iso(now)).run();
  // A non-empty lock that could be taken over was left behind by an interrupted run.
  return r.meta.changes?{token,interrupted:!!old?.value}:null;
}
export const releaseLock=(env,token)=>env.DB.prepare("UPDATE system_state SET value='',updated_at=? WHERE key='collect_lock' AND value=?").bind(iso(Date.now()),token).run();

export function rateLimit(e){
  const text=String(e?.message||e);
  if(e?.httpStatus)return e.httpStatus===429?{by:"source",daily:false}:null;
  const daily=/time limit exceeded for today/i.test(text);
  return daily||/code:? ?429|rate limit/i.test(text)?{by:"provider",daily}:null;
}

// Retry-After is either seconds or an HTTP date.
export function retryAfterMs(value,now=Date.now()){
  const ms=/^\s*\d+\s*$/.test(value??"")?value*1000:Date.parse(value)-now;
  return ms>0?Math.min(ms,DAY):0;
}

// 1, 2, 4 … 60 minutes, never shorter than what the provider or source asked for, plus up to 20% jitter.
export const backoffMs=(attempt,floor=0,random=Math.random)=>Math.max(floor,Math.min(MIN*2**(attempt-1),HOUR))*(1+random()*.2);

// Returns the time before which no browser may be started, or 0 for "next scheduled run".
export function nextRetry(e,failures,now=Date.now(),random=Math.random){
  const limit=rateLimit(e),sourceBusy=e?.httpStatus===429||e?.httpStatus===503;
  let at=0;
  if(limit?.daily)at=(Math.floor(now/DAY)+1)*DAY+random()*2*MIN; // quota resets at 00:00 UTC
  else if(limit||sourceBusy){
    const asked=sourceBusy?retryAfterMs(e.retryAfter,now)||5*MIN:e.providerWaitMs||0;
    at=now+backoffMs(failures,asked,random);
  }else if(failures>=3)at=now+Math.min(backoffMs(failures-1,0,random),15*MIN);
  // The cron fires on whole minutes, so this is the time the retry really happens.
  return at&&Math.ceil(at/MIN)*MIN;
}

// Keeps only the newest runs, so diagnostics never grow.
export function appendRun(previous,entry){
  let log=[];
  try{log=JSON.parse(previous||"[]");}catch{}
  return JSON.stringify([...(Array.isArray(log)?log:[]),entry].slice(-RUNS_KEPT));
}
