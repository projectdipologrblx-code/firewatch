import {test} from "node:test";
import assert from "node:assert";
import {formatLocation,formatStatus} from "../src/format.js";

test("location formatting adds punctuation and case only",()=>{
  for(const [raw,shown] of [
    ["lope de vega sta cruz Manila","Lope de Vega, Sta. Cruz, Manila"],
    ["matambong Quezon City","Matambong, Quezon City"],
    ["Namayan Mandaluyong","Namayan, Mandaluyong"],
    ["NHA bagong silang caloocan city","NHA Bagong Silang, Caloocan City"],
    ["brgy san juan","Brgy. San Juan"],
    ["j.p. rizal Makati","J.P. Rizal, Makati"],
    ["Lamayan street sta ana Manila","Lamayan Street, Sta. Ana, Manila"],
    ["Tondo, Manila","Tondo, Manila"],
    ["unknown place","Unknown Place"],
    ["",""]
  ])assert.equal(formatLocation(raw),shown,raw);
  // Letters and word order are never changed.
  const key=v=>v.toLowerCase().replace(/[.,]/g,"");
  for(const v of ["lope de vega sta cruz Manila","ugnatan concepcion malabon"])assert.equal(key(formatLocation(v)),v.toLowerCase());
});
test("status formatting",()=>{
  for(const [raw,shown] of [["rubbish fire","Rubbish Fire"],["fire under control","Fire Under Control"],["for verification","For Verification"],["1st alarm","1st Alarm"],["task force alpha & fire out","Task Force Alpha & Fire Out"]])
    assert.equal(formatStatus(raw),shown);
});
