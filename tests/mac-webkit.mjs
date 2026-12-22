// Run the production React bundle in WebKit. All native calls and documents
// stay in a fresh, in-memory Tauri mock for each test. No network or accounts.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mountApp, original, second, copy, profile } from "../scripts/macos/webkit.mjs";
import { webkit } from "playwright";

let browser;
before(async () => { browser = await webkit.launch(); });
after(async () => { await browser?.close(); });

async function openApp(t, overrides = {}) {
  const page = await browser.newPage({viewport:{width:1060,height:744}});
  page.setDefaultTimeout(4500);
  const errors = await mountApp(page, overrides);
  t.after(async () => {
    const unexpected = await page.evaluate(() => window.fixture.unexpected);
    await page.close();
    assert.deepEqual([...errors, ...unexpected], []);
  });
  return page;
}

const button = (page, name) => page.getByRole("button", {name,exact:true});
const menu = (page, action) => page.evaluate(a => window.send("profile-menu",a),action);

test("Mac toolbar, example timeline and search at the minimum window size", async t => {
  const page = await openApp(t,{pending:null});
  await page.setViewportSize({width:740,height:530});
  assert.equal(await page.locator("header.mac .dots").count(),0);
  await page.locator('header.mac [title*="⌘O"]').waitFor();
  await button(page,"Try example").click();
  await button(page,"Since first").click();
  await page.locator(".strip button").nth(2).click();
  assert.equal(await page.locator(".strip button:disabled").count(),3);
  await page.locator(".strip button").last().click();
  await button(page,"Followers").click();
  await page.getByLabel("Search usernames").fill("EDEN");
  assert.deepEqual(await page.locator(".rows .user span").allTextContents(),["@eden.zip"]);
  await button(page,"Exit example").click();
  await button(page,"Browser setup").click();
  await page.getByText("⇧⌘G").waitFor();
});

test("Finder launch, File menu, Save As and delayed open while a dialog is active", async t => {
  const page = await openApp(t);
  await page.getByText("@example.one",{exact:true}).waitFor();
  await page.setViewportSize({width:740,height:530});
  assert.equal(await page.locator("header").evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  assert.equal(await page.locator(".plus .user span").textContent(),"@fresh");
  assert.equal(await page.locator(".minus .user span").textContent(),"@old");
  await menu(page,"save-as");
  await page.getByText("Copy.stalkxr").waitFor();
  assert.equal(await page.evaluate(p=>window.fixture.files[p].data,copy),profile("example.one"));
  await menu(page,"open-profile");
  await page.getByText("@example.two",{exact:true}).waitFor();
  await button(page,"Auto-sync").click();
  await page.getByRole("dialog").waitFor();
  await page.evaluate(p => { window.fixture.pending = p; return window.send("profile-pending"); },original);
  await button(page,"Close auto-sync").click();
  await page.getByText("@example.one",{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.fixture.calls.filter(x=>x==="read_profile").length),3);
});

test("Paste, verify, cancel discard and save a new baseline", async t => {
  const page = await openApp(t, {pending:null});
  await page.getByLabel("Instagram username").fill("local.test");
  await button(page,"Import list").click();
  await button(page,"Paste list").click();
  await page.getByLabel("Usernames",{exact:true}).fill("@first\nSECOND\nfirst");
  await button(page,"Review usernames").click();
  assert.equal(await button(page,"Set baseline").isDisabled(),true);
  await page.getByRole("checkbox").check();
  await button(page,"Set baseline").click();
  await page.getByText("Baseline",{exact:true}).waitFor();
  await menu(page,"open-profile");
  await page.waitForFunction(()=>window.fixture.calls.includes("plugin:dialog|message"));
  await button(page,"Save").click();
  await page.getByText("Copy.stalkxr").waitFor();
  const result = await page.evaluate(p=>JSON.parse(window.fixture.files[p].data),copy);
  assert.equal(result.handle,"local.test");
  assert.deepEqual(result.snapshots[0].followers,["first","second"]);
});

test("A different profile cannot silently reuse the last profile’s export folder", async t => {
  const page = await openApp(t,{schedule:{path:second,handle:"example.two",time:"04:09",
    folder:"/Users/Test/Drive/second",notify:false},open:"/Users/Test/Drive/first"});
  await button(page,"Auto-sync").click();
  const replace = button(page,"Replace schedule");
  await replace.waitFor();
  assert.equal(await replace.isDisabled(),true);
  await page.getByText("Setup and local folder options").click();
  await button(page,"Use local folder").click();
  await page.locator(".driveReport strong").waitFor();
  await replace.click();
  await page.getByText(/Auto-sync enabled/).waitFor();
  const saved = await page.evaluate(()=>window.fixture.schedule);
  assert.equal(saved.folder,"/Users/Test/Drive/first");
  assert.equal(saved.handle,"example.one");
  assert.equal(saved.notify,false);
});

test("A failed local folder preview leaves scheduling off", async t => {
  const page = await openApp(t,{open:"/Users/Test/Drive/empty",previewError:"No follower exports found"});
  await button(page,"Auto-sync").click();
  await page.getByText("Setup and local folder options").click();
  await button(page,"Use local folder").click();
  await page.getByRole("alert").waitFor();
  assert.equal(await button(page,"Enable auto-sync").isDisabled(),true);
  assert.equal(await page.evaluate(()=>window.fixture.schedule),null);
});

test("A saved schedule can change time, then turn off, without losing the folder", async t => {
  const schedule = {path:original,handle:"example.one",time:"04:09",folder:"/Users/Test/Drive/first",notify:false};
  const page = await openApp(t,{schedule});
  await button(page,"Auto-sync").click();
  await page.locator('input[type="time"]').fill("23:59");
  await button(page,"Save changes").click();
  await page.getByText(/Auto-sync enabled/).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.fixture.schedule),{...schedule,time:"23:59"});
  await button(page,"Auto-sync").click();
  await button(page,"Turn off").click();
  await page.getByText("Auto-sync is off.").waitFor();
  assert.equal(await page.evaluate(()=>window.fixture.schedule),null);
});

test("Save protects external edits and Save As retains the open profile", async t => {
  const page = await openApp(t);
  await page.getByText("@example.one",{exact:true}).waitFor();
  await page.evaluate(p=>{ window.fixture.files[p] = {revision:"2", data:"external change"}; },original);
  await menu(page,"save-profile");
  await page.getByText("Profile changed on disk").waitFor();
  await menu(page,"save-as");
  await page.getByText("Copy.stalkxr").waitFor();
  assert.equal(await page.evaluate(p=>window.fixture.files[p].data,original),"external change");
  assert.equal(await page.evaluate(p=>window.fixture.files[p].data,copy),profile("example.one"));
});
