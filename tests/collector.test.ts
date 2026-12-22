import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { parseHTML } from "linkedom";

const code = readFileSync(new URL("../extension/collector.js", import.meta.url), "utf8");
function fixture(count:number, total:number, controls=true) {
  const {document, HTMLElement, Node} = parseHTML('<html><body><a id="open">'+count+' followers</a></body></html>');
  const location = new URL("https://www.instagram.com/test/");
  Object.defineProperty(HTMLElement.prototype,"getClientRects",{value:()=>[{}], configurable:true});
  const dialog = document.createElement("section");
  dialog.setAttribute("role","dialog");
  dialog.setAttribute("aria-label","Followers");
  const list = document.createElement("div");
  let loaded=0;
  let scroll=0;
  function grow() {
    const end = Math.min(loaded+12,total);
    while(loaded<end) {
      const row=document.createElement("span");
      const name="user"+loaded;
      row.innerHTML='<a href="/'+name+'/"></a><a href="/'+name+'/">'+name+'</a>'+(controls?'<button>Remove</button>':'');
      list.append(row);
      loaded++;
    }
  }
  grow();
  Object.defineProperties(list,{
    scrollTop:{get:()=>scroll,set:(v:number)=>{scroll=Math.min(v,Math.max(0,loaded*50-300));}},
    scrollHeight:{get:()=>loaded*50},clientHeight:{value:300}
  });
  dialog.append(list);
  document.getElementById("open")!.onclick=()=>document.body.append(dialog);
  const collect=runInNewContext(code+"\ncollectFollowers",{document,location,URL,Node,getComputedStyle:()=>({overflowY:"auto"})});
  const progress:number[]=[];
  return {progress,start:(cancel=false)=>collect("test",(n:number)=>{progress.push(n);return !cancel;},
    async()=>{if(scroll+300>=loaded*50)grow();})};
}

test("automatic scrolling collects all handles, not photo links or the public counter",async()=>{
  const job=fixture(189,191);
  const result=await job.start();
  assert.equal(result.followers.length,191);
  assert.equal(result.confirmed,191);
  assert.equal(new Set(result.followers).size,191);
  assert.ok(job.progress.includes(12));
  assert.equal(job.progress.at(-1),191);
});

test("incomplete or ambiguous lists are rejected and a job can be cancelled",async()=>{
  await assert.rejects(fixture(100,50).start(), /couldn’t be verified/);
  await assert.rejects(fixture(5,6,false).start(), /couldn’t be verified/);
  await assert.rejects(fixture(50,50).start(true), /cancelled/);
  assert.equal((await fixture(70,70,false).start()).followers.length,70);
});
