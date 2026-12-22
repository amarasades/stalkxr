import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("the browser bridge only accepts the paired desktop job and its own background tab", async () => {
  const local = "http://127.0.0.1:23456/stalkxr/"+"c".repeat(32);
  const target = "https://www.instagram.com/test/";
  const jobs:Record<string,unknown> = {};
  const closed:number[] = [];
  const posts:string[] = [];
  const chrome = {
    storage:{session:{
      get:(k:string)=>({[k]:jobs[k]}),
      set:(row:Record<string,unknown>)=>Object.assign(jobs,row),
      remove:(k:string)=>{delete jobs[k];}
    }},
    runtime:{onMessage:{addListener:()=>{}}},
    tabs:{
      onRemoved:{addListener:()=>{}},
      create:({active}:{active:boolean})=>{assert.equal(active,false);return {id:42};},
      update:(id:number,opts:{url:string})=>{assert.equal(id,42);assert.equal(opts.url,target);},
      get:()=>({active:false}),
      remove:(id:number)=>closed.push(id)
    }
  };
  const worker=readFileSync(new URL("../extension/worker.js",import.meta.url),"utf8");
  const route=runInNewContext(worker+"\nroute",{
    chrome, URL, AbortSignal, importScripts:()=>{}, STALKXR_PAIR:"local",
    fetch:(url:string,opt:{body:string;credentials:string;redirect:string})=>{
      assert.equal(url,local);
      assert.equal(opt.credentials,"omit");
      assert.equal(opt.redirect,"error");
      posts.push(JSON.parse(opt.body).type);
      return {ok:true};
    }
  });
  const start = {type:"start",pair:"local",handle:"test"};
  const browser = {tab:{id:5},frameId:0,url:local};
  const page = {tab:{id:42},frameId:0,url:target};
  assert.equal(await route({...start,pair:"wrong"},browser),null);
  assert.equal(await route(start,{...browser,url:"https://example.com/"}),null);
  assert.equal(await route({type:"check"},page),null);
  assert.deepEqual(posts,[]);
  await route(start,browser);
  assert.equal((await route({type:"check"},page)).handle,"test");
  assert.equal(await route({type:"check"},{...page,tab:{id:10}}),null);
  assert.ok(await route({type:"progress",count:1},page));
  assert.ok(await route({type:"done",followers:["a"],count:1,handle:"test",confirmed:1},page));
  assert.deepEqual(posts,["ready","progress","done"]);
  assert.deepEqual(closed,[5,42]);
  assert.deepEqual(jobs,{});
});
