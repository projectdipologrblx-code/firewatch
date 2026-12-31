import {test} from "node:test";
import assert from "node:assert";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {pollSource,api} from "../src/index.js";
// Wording seen on txtfire.net/alerts-2/ on 2027-01-01 (read as text, not through the browser scraper).
const row=(time,alert,type="MANILA")=>({time:"2027-01-01 "+time,type,alert});
const rows=[row("00:00:57","MR UBE BREAKING NEWS","NEWS"),
 row("00:56:22","Fire Alert!->Ugnatan Concepcion Malabon : Fire Under Control\nNamayan Mandaluyong : Rubbish Fire\n->Matambong Quezon City : For Verification"),
 row("00:44:00","Fire Alert!->Ugnatan Concepcion Malabon : 1st Alarm\nNamayan Mandaluyong : For Verification\n->matambong quezon city : for verification\n->Lamayan street sta ")];
const db=new DatabaseSync(":memory:");db.exec(readFileSync("schema.sql","utf8"));
const stmt=(sql,a=[])=>({bind:(...x)=>stmt(sql,x),first:async()=>db.prepare(sql).get(...a)??null,all:async()=>({results:db.prepare(sql).all(...a)}),run:async()=>db.prepare(sql).run(...a)});
const env={SOURCE_URL:"https://txtfire.net/alerts-2/",DB:{prepare:stmt,batch:async l=>{for(const s of l)await s.run();}}};
const count=()=>({...db.prepare("SELECT (SELECT COUNT(*) FROM incidents) i,(SELECT COUNT(*) FROM observations) o").get()});
test("bundled rows, duplicates, failure",async()=>{
  assert.equal((await pollSource(env,async()=>rows)).skipped,1);
  assert.deepEqual(count(),{i:3,o:5});
  assert.equal((await pollSource(env,async()=>rows)).count,0);
  await assert.rejects(pollSource(env,async()=>[]));
  assert.deepEqual(count(),{i:3,o:5});
});
test("search and status filters",async()=>{
  const get=async s=>(await (await api(new URL("http://x/api/incidents?view=history&"+s),env)).json()).items.length;
  assert.equal(await get("q=malabon"),1);
  assert.equal(await get("status=pending"),1);
  assert.equal(await get("q=%25"),0);
});
