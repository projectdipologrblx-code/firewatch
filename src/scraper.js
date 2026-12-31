import puppeteer from "@cloudflare/puppeteer";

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

// Launch and close per poll: an idle kept-alive browser would be billed around the clock.
export async function scrapeRows(env){
  const browser=await puppeteer.launch(env.BROWSER);
  try{
    const page=await browser.newPage();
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
  }finally{await browser.close();}
}
