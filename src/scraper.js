// Runs in the rendered page; finds tables by their visible headings.
function readRows(){
  return [...document.querySelectorAll("table")].flatMap(t=>{
    const rows=[...t.rows].map(r=>[...r.cells].map(c=>c.innerText.trim()));
    const h=(rows.find(r=>r.includes("Alert"))||[]);
    const [a,b,c]=["Time","Type","Alert"].map(n=>h.indexOf(n));
    if(Math.min(a,b,c)<0)return [];
    return rows.filter(r=>r!==h&&r[c]).map(r=>({time:r[a],type:r[b],alert:r[c]}));
  }).slice(0,25);
}

// No kept-alive browser: idle time counts against browser hours. A session is only reused when an
// earlier run of this app recorded it and did not get to close it.
const DEADLINE_MS=50_000;

async function openBrowser(env,lib,session,report){
  if(session.id){
    report.reuseAttempted=true;
    let live;
    try{live=(await lib.sessions(env.BROWSER)).find(s=>s.sessionId===session.id);}catch{report.cleanup.push("could not list sessions");}
    if(live?.connectionId)throw new Error("Previous browser session is still in use");
    if(live){
      try{const browser=await lib.connect(env.BROWSER,session.id);report.browser="reused";return browser;}
      catch{report.cleanup.push("leftover session unreachable; left to time out");}
    }else report.cleanup.push("cleared old session record");
    await session.save("");
  }
  report.launchAttempted=true;
  // acquire and connect are separate so the session ID is recorded even if connecting fails.
  const {sessionId}=await lib.acquire(env.BROWSER);
  await session.save(sessionId);
  const browser=await lib.connect(env.BROWSER,sessionId);
  report.browser="launched";
  return browser;
}

// The library drops the response headers (including Retry-After), so ask for the live limits instead.
async function addLimits(e,env,lib){
  if(!/429|rate limit/i.test(e.message))return;
  try{
    const l=await lib.limits(env.BROWSER);
    e.providerWaitMs=l.timeUntilNextAllowedBrowserAcquisition;
    e.limits={activeSessions:l.activeSessions.length,maxSessions:l.maxConcurrentSessions,allowedNow:l.allowedBrowserAcquisitions,waitMs:e.providerWaitMs};
  }catch{}
}

async function readPage(browser,env){
  const page=await browser.newPage();
  // Only text is read, so skipping these shortens the billed browser time.
  await page.setRequestInterception(true);
  page.on("request",r=>{(/^(image|media|font)$/.test(r.resourceType())?r.abort():r.continue()).catch(()=>{});});
  const res=await page.goto(env.SOURCE_URL,{waitUntil:"domcontentloaded",timeout:25000});
  if(!res?.ok())throw Object.assign(new Error(`Source returned HTTP ${res?.status()}`),{httpStatus:res?.status(),retryAfter:res?.headers()["retry-after"]});
  let last="",rows=[];
  for(let i=0;i<10;i++){
    await new Promise(r=>setTimeout(r,1500));
    rows=await page.evaluate(readRows);
    const now=JSON.stringify(rows);
    if(rows.length&&now===last){
      const n=await page.evaluate(()=>+(document.body.innerText.match(/\b(\d+) updates\b/)?.[1]||0));
      if(rows.length<Math.min(n,25))throw Object.assign(new Error(`Incomplete page: ${rows.length} of ${n} rows`),{incomplete:true});
      return rows;
    }
    last=now;
  }
  throw Object.assign(new Error("Alert table missing or still changing (layout change or block)"),{incomplete:true});
}

export async function scrapeRows(env,{session,report},lib){
  lib??=(await import("@cloudflare/puppeteer")).default;
  let browser,timer;
  try{browser=await openBrowser(env,lib,session,report);}
  catch(e){await addLimits(e,env,lib);throw e;}
  try{
    const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error("Collection timed out")),DEADLINE_MS);});
    return await Promise.race([readPage(browser,env),deadline]);
  }finally{
    clearTimeout(timer);
    // A failed close must not hide the real error; the recorded ID lets the next run finish the job.
    try{await browser.close();await session.save("");report.cleanup.push("browser closed");}
    catch{report.cleanup.push("close failed");}
  }
}
