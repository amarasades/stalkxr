import { webkit } from "playwright";
import { example } from "../../src/history.ts";
import { mountApp } from "./webkit.mjs";

// This module is a developer tool. Nothing here is loaded by the shipped app.
const smoke = process.argv.includes("--smoke");
const browser = await webkit.launch({headless:smoke});
try {
  const page = await browser.newPage({viewport:{width:1060,height:780}});
  const sample = "/Users/Demo/Documents/Studio.stalkxr";
  const errors = await mountApp(page, {
    pending:null, open:sample, save:"/Users/Demo/Documents/Preview.stalkxr",
    preview:true, connected:true, files:{[sample]:{data:JSON.stringify(example()),revision:"1"}}
  });
  await page.evaluate(() => {
    document.title = "Stalkxr · Offline Mac interface preview";
    const bar = document.createElement("aside");
    bar.style.cssText = "height:36px;display:flex;align-items:center;justify-content:center;gap:14px;background:#28282b;color:#fff;font:13px var(--font)";
    bar.innerHTML = "<strong>WebKit preview</strong><span>Sample data only. Files and sync are simulated. Closing clears all changes.</span>";
    document.body.prepend(bar);
    document.getElementById("root").style.height = "calc(100vh - 36px)";
    // Let a Windows keyboard drive the same menu events as the Mac app.
    window.addEventListener("keydown",event=>{
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key !== "s" && key !== "o") return;
      event.preventDefault();
      window.send("profile-menu",key==="o" ? "open-profile" : event.shiftKey ? "save-as" : "save-profile");
    });
  });
  await page.getByRole("button",{name:"Open profile",exact:true}).click();
  await page.getByText("@studio.sample",{exact:true}).waitFor();
  await page.locator("header .saveGroup button:enabled").first().waitFor();
  await page.evaluate(() => Promise.all(document.getAnimations().map(anim => anim.finished.catch(()=>{}))));
  if (smoke) {
    if (process.env.STALKXR_PREVIEW_SCREENSHOT) {
      await page.screenshot({path:process.env.STALKXR_PREVIEW_SCREENSHOT});
    }
    await page.keyboard.press("Control+Shift+s");
    await page.getByText("Preview.stalkxr",{exact:true}).waitFor();
    const unexpected = await page.evaluate(() => window.fixture.unexpected);
    if (errors.length || unexpected.length) throw Error([...errors,...unexpected].join(", "));
    console.log("WebKit preview loaded and saved a sample profile in memory.");
  } else {
    console.log("Close the WebKit preview window to finish.");
    await new Promise(resolve => {
      page.once("close", resolve);
      browser.once("disconnected", resolve);
    });
  }
} finally {
  await browser.close();
}
