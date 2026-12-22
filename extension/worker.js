importScripts("pair.js");

const storage = chrome.storage.session;
const validURL = /^http:\/\/127\.0\.0\.1:\d+\/stalkxr\/[a-f0-9]{32}$/;
const validName = /^[a-z0-9._]{1,30}$/;
async function post(job, payload) {
  const response = await fetch(job.url, {
    method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(payload),
    credentials: "omit", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(6000),
  });
  return response.ok;
}

async function route(msg, sender) {
  const tab = sender.tab?.id;
  if (tab == null || sender.frameId !== 0 || !sender.url) return null;
  if (msg.type === "start") {
    if (!validURL.test(sender.url) || msg.pair !== STALKXR_PAIR || !validName.test(msg.handle)) return null;
    const job = { url: sender.url, handle: msg.handle, started: Date.now() };
    if (!await post(job, {type:"ready"})) return null;
    const target = await chrome.tabs.create({url:"about:blank",active:false});
    await storage.set({[target.id]:job});
    await chrome.tabs.update(target.id, { url:"https://www.instagram.com/" + job.handle + "/" });
    await chrome.tabs.remove(tab);
    return null;
  }
  const job = (await storage.get(String(tab)))[tab];
  if (!job || !validURL.test(job.url) || Date.now() - job.started > 600000) return null;
  if (!sender.url.startsWith("https://www.instagram.com/")) return null;
  if (msg.type === "check") return {handle:job.handle};
  if (!["progress","done","error"].includes(msg.type)) return null;
  let ok = false;
  try { ok = await post(job, msg); }
  finally {
    if (msg.type !== "progress" || !ok) {
      await storage.remove(String(tab));
      // Leave a tab alone if the user took it over or it navigated elsewhere.
      const current = await chrome.tabs.get(tab);
      if (!current.active && new URL(sender.url).pathname.split("/")[1] === job.handle) {
        await chrome.tabs.remove(tab);
      }
    }
  }
  return ok;
}
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  route(msg, sender).then(reply, () => reply(null));
  return true;
});
chrome.tabs.onRemoved.addListener(tab => { void storage.remove(String(tab)); });
