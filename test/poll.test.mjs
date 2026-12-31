import {test} from "node:test";
import assert from "node:assert";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {pollSource} from "../src/index.js";
// Alert wording copied from a search snapshot of txtfire.net/alerts-2/; the HTML wrapper is assumed.
const row=(t,a)=>`<tr><td>2026-11-07 ${t}</td><td>MANILA</td><td>Fire Alert!-&gt;${a}</td></tr>`;
const B="blumentrit sta cruz manila",P="Brgy pinagbuhatan pasig",J="jacinto roxas block 6 tondo manila";
const html=[row("13:19:58",B+" : For Verification"),row("13:20:25",B+" : Positive Alarm"),row("13:27:58",B+" : 1st Alarm"),
 row("19:35:12",P+" : For Verification"),row("19:46:00",`${P} : For Verification->${J} : Electrical Fire &amp; Fire Out`),row("19:48:11",P+" : Fire Under Control")].join("");
const db=new DatabaseSync(":memory:");db.exec(readFileSync("schema.sql","utf8"));db.exec(readFileSync("schema.sql","utf8"));
const stmt=(sql,a=[])=>({bind:(...x)=>stmt(sql,x),first:async()=>db.prepare(sql).get(...a)??null,all:async()=>({results:db.prepare(sql).all(...a)}),run:async()=>db.prepare(sql).run(...a)});
const env={DB:{prepare:stmt,batch:async l=>{for(const s of l)await s.run();}}};
const count=()=>db.prepare("SELECT (SELECT COUNT(*) FROM incidents) i,(SELECT COUNT(*) FROM observations) o").get();
const reply=(body,init)=>{globalThis.fetch=async()=>new Response(body,init);};
test("lifecycle, duplicates, 304, failures",async()=>{
  reply(html);await pollSource(env);
  assert.deepEqual({...count()},{i:3,o:6});
  assert.deepEqual(db.prepare("SELECT classification c FROM incidents ORDER BY rowid").all().map(r=>r.c),["active","active","closed"]);
  assert.equal((await pollSource(env)).count,0);
  reply(null,{status:304});await pollSource(env);
  for(const [b,s] of [["<html>blocked</html>",200],["",500],["",429]]){reply(b,{status:s});await assert.rejects(pollSource(env));}
  assert.deepEqual({...count()},{i:3,o:6});
  assert.equal((await pollSource(env)).skipped,true);
});
