// An untrusted page cannot launch a job. The worker checks the per-installation
// identifier in the desktop app's single-use page before opening any tabs.
if (/^\/stalkxr\/[a-f0-9]{32}$/.test(location.pathname)) {
  const marker = document.getElementById("stalkxr-job");
  if (marker) chrome.runtime.sendMessage({
    type: "start", pair: marker.dataset.pair, handle: marker.dataset.handle
  });
}
