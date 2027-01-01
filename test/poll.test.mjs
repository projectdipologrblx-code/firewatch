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
const stmt=(sql,a=[])=>({bind:(...x)=>stmt(sql,x),first:async()=>db.prepare(sql).get(...a)??null,all:async()=>({results:db.prepare(sql).all(...a)}),run:async()=>({meta:{changes:Number(db.prepare(sql).run(...a).changes)}})});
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
test("parent alerts keep every listed incident, including repeated wording",async()=>{
  const get=async s=>(await api(new URL("http://x/api/incidents?group=1&"+s),env)).json();
  const {groups}=await get("view=history");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM alerts").get().n,2);
  assert.equal(groups.find(g=>g.source_timestamp==="2027-01-01 00:56:22").items.length,3);
  // A later row that only repeats known wording writes no observation but is still grouped.
  const before=count();
  await pollSource(env,async()=>[row("01:13:00","Fire Alert!->Namayan Mandaluyong : Rubbish Fire\n->Matambong Quezon City : For Verification"),...rows]);
  assert.deepEqual(count(),before);
  const latest=(await get("view=history&q=namayan")).groups[0];
  assert.equal(latest.source_timestamp,"2027-01-01 01:13:00");
  assert.deepEqual(latest.items.map(i=>i.location_display),["Namayan, Mandaluyong","Matambong, Quezon City"]);
});
test("formatted search, unchanged originals, collection failure is not a website failure",async()=>{
  const items=(await (await api(new URL("http://x/api/incidents?view=history&q="+encodeURIComponent("Matambong, Quezon City")),env)).json()).items;
  assert.equal(items.length,1);
  assert.equal(items[0].location,"matambong quezon city"); // first-seen source wording, untouched
  assert.equal(items[0].location_display,"Matambong, Quezon City");
  await assert.rejects(pollSource(env,async()=>{throw new Error("blocked")}));
  const d=await (await api(new URL("http://x/api/summary"),env)).json();
  assert.equal(d.site.status,"online");
  assert.equal(d.system.status,"error");
  db.prepare("UPDATE system_state SET value=? WHERE key='last_check_at'").run(new Date(Date.now()-36e5).toISOString());
  assert.equal((await (await api(new URL("http://x/api/summary"),env)).json()).site.status,"degraded");
});
test("collection and grouping still work before the new tables are applied",async()=>{
  db.exec("DROP TABLE alert_items;DROP TABLE alerts");
  await pollSource(env,async()=>rows);
  const d=await (await api(new URL("http://x/api/incidents?view=history&group=1"),env)).json();
  assert.equal(d.groups.length,3);
});
