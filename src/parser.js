export function classifyStatus(s){
  if(/fire out/i.test(s))return "closed";
  if(/for verification/i.test(s))return "pending";
  if(/negative|false alarm/i.test(s))return "unverified";
  return /alarm|task force|under control|positive|smoke|(rubbish|grass|electrical|vehicular|structural) fire/i.test(s)?"active":"unverified";
}
export const normalizeKey=v=>v.toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();

// The source separates location and status with ":", "/" or only a space.
const KNOWN=/^(.+?)(?:\s*[:/]\s*|\s+)((?:for verification|fire out|negative alarm|false alarm|positive alarm|fire under control|(?:first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th|general) alarm|task force \w+|(?:rubbish|grass|electrical|vehicular|structural) fire)(?: & fire out)?)$/i;

export function parseRows(rows){
  const items=[],alerts=[];let skipped=0;
  for(const {time,type,alert} of rows){
    if(/news/i.test(type)||!/fire alert!/i.test(alert))continue;
    const sourceTimestamp=/^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(time)?time:null;
    const parts=alert.replace(/^.*?fire alert!/i,"").split(/->|\n/).map(p=>p.trim()).filter(Boolean);
    const group={sourceTimestamp,rawText:alert,items:[],unreadable:0};
    alerts.push(group);
    parts.forEach((part,n)=>{
      let m=part.match(KNOWN);
      // Long rows are cut off by the source, so an unrecognised final fragment is not trusted.
      if(!m&&!(alert.length>=140&&n===parts.length-1))m=part.match(/^(.+):\s*(.+)$/);
      if(!m){skipped++;group.unreadable++;return;}
      const location=m[1].trim(),status=m[2].trim();
      const item={sourceKey:normalizeKey(location),sourceTimestamp,location,status,
        classification:classifyStatus(status),category:"Fire",rawText:alert};
      items.push(item);group.items.push(item);
    });
  }
  // oldest first so status transitions replay in order
  items.sort((a,b)=>String(a.sourceTimestamp).localeCompare(String(b.sourceTimestamp)));
  alerts.sort((a,b)=>String(a.sourceTimestamp).localeCompare(String(b.sourceTimestamp)));
  return {items,skipped,alerts};
}
