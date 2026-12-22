import test from "node:test";
import assert from "node:assert/strict";
import {preferred} from "../src/methods.ts";

test("prefer an enabled browser, otherwise use connected Drive or local files",()=>{
  assert.equal(preferred(null,true,true),"browser");
  assert.equal(preferred(null,false,true),"drive");
  assert.equal(preferred(null,false,false),"file");
});
test("disconnecting never silently changes a saved choice to browser collection",()=>{
  assert.equal(preferred("drive",true,false),"drive");
  assert.equal(preferred("file",true,true),"file");
  assert.equal(preferred("browser",false,true),"browser");
});
