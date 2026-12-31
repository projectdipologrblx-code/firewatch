const ENT={nbsp:" ",amp:"&",quot:'"',apos:"'",lt:"<",gt:">"};
const clean=v=>v.replace(/<(script|style)[\s\S]*?<\/\1>/gi," ").replace(/<[^>]+>/g," ")
 .replace(/&(#x?[0-9a-f]+|\w+);/gi,(m,e)=>e[0]==="#"?String.fromCodePoint(e[1].toLowerCase()==="x"?parseInt(e.slice(2),16):+e.slice(1)):ENT[e.toLowerCase()]??m)
 .replace(/\s+/g," ").trim();

export function classifyStatus(s){
  if(/fire out/i.test(s))return "closed";
  if(/for verification/i.test(s))return "pending";
  if(/negative|false alarm/i.test(s))return "unverified";
  return /alarm|task force|under control|positive|smoke|(rubbish|grass|electrical|vehicular|structural) fire/i.test(s)?"active":"unverified";
}
export const normalizeKey=v=>v.toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();

// Row format: time | type | "Fire Alert!->location : status[->location : status]"
export function parseSourceHtml(html,sourceUrl){
  const out=[];
  for(const [,row] of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
    const cells=[...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>clean(m[1]));
    const alert=cells.find(c=>/fire alert!/i.test(c));
    if(!alert)continue;
    const time=cells.find(c=>/^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(c))||null;
    for(const part of alert.replace(/^.*?fire alert!\s*/i,"").split("->")){
      const i=part.lastIndexOf(" : ");
      if(i<0)continue;
      const location=part.slice(0,i).trim(),status=part.slice(i+3).trim();
      if(location&&status)out.push({sourceKey:normalizeKey(location),sourceTimestamp:time,location,status,
        classification:classifyStatus(status),category:"Fire",rawText:alert,sourceUrl});
    }
  }
  // oldest first so status transitions replay in order
  return out.sort((a,b)=>String(a.sourceTimestamp).localeCompare(String(b.sourceTimestamp)));
}

// Only follow frames hosted by TXTFIRE itself.
export function frameUrls(html,base){
  return [...html.matchAll(/<iframe\b[^>]*?\ssrc=["']([^"']+)["']/gi)].flatMap(m=>{
    try{const u=new URL(m[1].replace(/&amp;/g,"&"),base);
      return u.protocol==="https:"&&/(^|\.)txtfire\.net$/.test(u.hostname)?[u.href]:[];}catch{return [];}
  }).slice(0,3);
}
