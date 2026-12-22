// Provide an isolated frontend fixture for the Windows WebKit preview and tests.
// Fulfill all asset requests from dist. Never expose a filesystem or a live account.
import { readFile } from "node:fs/promises";

export const original = "/Users/Test & Co/Documents/Échantillon.stalkxr";
export const second = "/Users/Test & Co/Documents/Another profile.stalkxr";
export const copy = "/Users/Test & Co/Documents/Copy.stalkxr";
export const profile = handle => JSON.stringify({
  format: "stalkxr", version: 1, handle,
  snapshots: [
    { at: 10000, source: "export", followers: ["kept", "old"] },
    { at: 20000, source: "daily", followers: ["fresh", "kept"] },
  ]
});

function installBridge({mockIPC, mockWindows}) {
  window.isTauri = true;
  Object.defineProperty(navigator, "platform", { value: "MacIntel" });
  mockWindows("main");
  const state = window.fixture;
  mockIPC((cmd, args) => {
    state.calls.push(cmd);
    if (state.preview) {
      switch(cmd) {
        case "plugin:dialog|open":
          if (args.options.directory) return "/Users/Demo/Drive/Exports";
          if (args.options.multiple) return ["/Users/Demo/followers_1.json"];
          return state.open;
        case "plugin:dialog|message":
          return args.message.startsWith("Discard") ? "Discard" : "No";
        case "check_public": return {displayName:"Sample profile",countLabel:"3",followers:["pixel.day","sora_82","new.name"]};
        case "read_export": return ["pixel.day","new.name","demo.user"];
        case "scan_browser": return {count:3,followers:["pixel.day","sora_82","demo.user"]};
        case "connect_google": state.connected=true; return;
        case "forget_google": state.connected=false; return;
        case "first_google": return {names:["pixel.day","demo.user"],delivery:"Sample export",batches:1};
      }
    }
    switch (cmd) {
      case "startup_profile": {
        const path = state.pending;
        state.pending = null;
        return path;
      }
      case "plugin:dialog|open": return state.open;
      case "plugin:dialog|save": return state.save;
      case "plugin:dialog|message": return state.answer;
      case "read_profile": return state.files[args.path];
      case "profile_revision": return state.files[args.path]?.revision;
      case "write_profile": {
        const file = state.files[args.path];
        if (args.expected && args.expected !== file?.revision) throw Error("Profile changed on disk");
        const revision = String(Number(file?.revision || 0) + 1);
        state.files[args.path] = {data: args.data, revision};
        if (state.preview) state.open = args.path;
        return revision;
      }
      case "google_configured": return true;
      case "google_connected": return state.connected;
      case "prepare_browser": return "/Users/Test/Library/Application Support/com.amarasades.stalkxr/Stalkxr Capture";
      case "daily_settings": return { schedule: state.schedule, status: null };
      case "set_daily": state.schedule = args.schedule; return;
      case "preview_drive":
        if (state.previewError) throw Error(state.previewError);
        return {names:["kept", "other"], additional:["other"], baseline:2, batches:1};
      default: state.unexpected.push(cmd); throw Error("Unexpected native command " + cmd);
    }
  }, {shouldMockEvents:true});
  window.send = (event, payload) => window.__TAURI_INTERNALS__.invoke("plugin:event|emit", {event,payload});
}

export async function mountApp(page, overrides = {}) {
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const html = await readFile("dist/index.html","utf8");
  const mocks = await readFile("node_modules/@tauri-apps/api/mocks.js","utf8");
  const host = "https://stalkxr.test";
  await page.context().route("**/*", route => {
    const {origin,pathname} = new URL(route.request().url());
    if (origin === host) {
      if (pathname === "/") return route.fulfill({ contentType:"text/html", body:html });
      if (pathname === "/mocks.js") return route.fulfill({ contentType:"text/javascript", body:mocks });
      if (/^\/assets\/[\w.-]+$/.test(pathname)) {
        const path = "dist" + pathname;
        if (path.endsWith(".js")) {
          return readFile(path, "utf8").then(js => route.fulfill({ contentType:"text/javascript",
            body:'import * as mocks from "/mocks.js";(' + installBridge + ')(mocks);\n' + js }));
        }
        return route.fulfill({path});
      }
    }
    errors.push("Blocked request " + pathname);
    return route.abort();
  });
  await page.addInitScript(state => { window.fixture = state; }, {
    pending:original, open:second, save:copy, answer:"Keep editing", connected:false,
    files:{ [original]:{data:profile("example.one"),revision:"1"}, [second]:{data:profile("example.two"),revision:"1"} },
    schedule:null, calls:[], unexpected:[], ...overrides
  });
  await page.goto(host);
  await page.waitForFunction(() => window.fixture.calls.includes("startup_profile"));
  await page.evaluate(() => document.fonts.ready.then(() => true));
  return errors;
}
