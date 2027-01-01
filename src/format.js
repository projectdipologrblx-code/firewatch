// Presentation layer. Builds display text from stored source wording.
// Nothing here is written back to D1: the original text stays unchanged.
const SMALL=new Set(["de","del","dela","delos","ng","sa","at","of","and","y","the","for","in","on","near"]);
const ABBR={sta:"Sta.",sto:"Sto.",brgy:"Brgy.",ave:"Ave.",blvd:"Blvd.",st:"St.",rd:"Rd.",ext:"Ext.",cor:"cor.",subd:"Subd.",vill:"Vill."};
const UPPER=new Set(["edsa","nha","bgc","qc","up","sm","mrt","lrt","naia","nlex","slex","ii","iii","iv","vi","vii","viii","ix"]);
// Places that may end a source location. A comma is added before them; no words are added.
const AREAS=["quezon city","caloocan city","makati city","pasig city","pasay city","taguig city","marikina city","manila city","manila","caloocan","las pinas","las piñas","makati","malabon","mandaluyong","marikina","muntinlupa","navotas","paranaque","parañaque","pasay","pasig","pateros","san juan","taguig","valenzuela","bulacan","cavite","laguna","rizal","batangas","pampanga","cebu city","davao city"];
// Districts are only separated when the location ends in Manila.
const MANILA=["sta cruz","santa cruz","sta mesa","santa mesa","sta ana","santa ana","tondo","sampaloc","paco","pandacan","malate","ermita","binondo","quiapo","san nicolas","port area","san miguel","san andres"];
// If one of these comes right before a match, the match is part of a longer name.
const JOINERS=new Set(["brgy","barangay","de","del","dela","ng","of","sa","st","sto","sta","jose","dr","jp","p","new","old"]);

const bare=w=>w.toLowerCase().replace(/[.,]+$/,"");
function word(w,i){
  const [,lead,core,tail]=w.match(/^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u);
  if(!core)return w;
  const k=core.toLowerCase();
  let out;
  if(Object.hasOwn(ABBR,k))return lead+ABBR[k]+tail.replace(/^\./,"");
  if(UPPER.has(k)||/^(\p{L}\.)+\p{L}?$/u.test(k))out=k.toUpperCase();
  else if(/\p{Ll}\p{Lu}/u.test(core))out=core; // McKinley
  else if(i&&SMALL.has(k))out=k;
  else if(/^\d+(st|nd|rd|th)$/.test(k))out=k;
  else out=k.replace(/(^|-)(\p{L})/gu,(m,a,b)=>a+b.toUpperCase());
  return lead+out+tail;
}
const tidy=v=>String(v??"").replace(/\s+/g," ").replace(/\s+([,.:;])/g,"$1").replace(/,(?=\S)/g,", ").replace(/^[\s\-–>:,]+|[\s\-–>:,]+$/g,"");
const titleCase=v=>v.split(" ").map(word).join(" ");

function suffix(words,list){
  for(const name of list){
    const n=name.split(" ").length,at=words.length-n;
    if(at>0&&words.slice(at).map(bare).join(" ")===name&&!JOINERS.has(bare(words[at-1])))return at;
  }
  return 0;
}

export function formatLocation(raw){
  const text=tidy(String(raw??"").replace(/^\s*fire alert\s*!?\s*(->)?/i,""));
  if(!text)return "";
  if(text.includes(","))return titleCase(text);
  const words=text.split(" "),cuts=[];
  const city=suffix(words,AREAS);
  if(city){
    cuts.push(city);
    if(/^manila( city)?$/i.test(words.slice(city).join(" "))){
      const district=suffix(words.slice(0,city),MANILA);
      if(district)cuts.push(district);
    }
  }
  return words.map((w,i)=>word(w,i)+(cuts.includes(i+1)?",":"")).join(" ");
}

export function formatStatus(raw){
  const text=tidy(raw);
  if(!text)return "";
  // Long free-form wording is a sentence, not a label: only its first letter changes.
  if(text.split(" ").length>7)return text[0].toUpperCase()+text.slice(1);
  return titleCase(text);
}

export const present=r=>({...r,location_display:formatLocation(r.location),status_display:formatStatus(r.current_status??r.status)});
