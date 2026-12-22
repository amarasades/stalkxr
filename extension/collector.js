// The only click is on the profile's follower-count link. All subsequent
// interactions are scrolls inside the visible Followers list.
async function collectFollowers(owner, progress, pause = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  const visible = el => el.getClientRects().length > 0;
  const path = () => location.pathname.toLowerCase();
  const profile = "/" + owner + "/";
  const checkProfile = () => {
    if (![profile, profile + "followers/"].includes(path())) {
      throw Error("The browser didn’t stay on this profile. No list was saved.");
    }
  };
  const names = new Set();
  const blocked = "The Followers list isn’t visible in this browser. Check the browser profile or import a complete export.";
  let link, count;
  for (let i=0; i<35; i++) {
    checkProfile();
    link = [...document.querySelectorAll('a, [role="link"]')].find(el =>
      visible(el) && /^[\d,. \u00a0]+[kmb]?\s+followers?$/i.test(el.innerText.trim()));
    if (link) break;
    await pause(500);
  }
  if (!link) throw Error(blocked);
  const label = link.querySelector("[title]")?.title || link.innerText.trim().replace(/\s+followers?$/i,"");
  if (!/^[\d, \u00a0]+$/.test(label)) throw Error("Instagram didn’t show an exact follower count. No sync was saved.");
  count = Number(label.replace(/[^\d]/g,""));
  if (!Number.isSafeInteger(count)) throw Error(blocked);
  if (!await progress(0)) throw Error("Scan cancelled.");
  link.click();
  let dialog;
  for (let i=0; i<30; i++) {
    checkProfile();
    dialog = [...document.querySelectorAll('[role="dialog"]')].find(el => visible(el)
      && (el.getAttribute("aria-label") === "Followers" || el.querySelector("h2")?.innerText.trim() === "Followers"));
    if (dialog) break;
    await pause(500);
  }
  if (!dialog) throw Error(blocked);

  let stable = 0, lastSize = -1, lastHeight = -1;
  for (let step=0; step<600; step++) {
    checkProfile();
    if (!dialog.isConnected || !visible(dialog) || dialog.querySelector("input")?.value) throw Error(blocked);
    const stop = [...dialog.querySelectorAll("h2,h3,span,div")].find(el =>
      !el.children.length && /^(suggested for you|suggestions for you|suggested accounts)$/i.test(el.textContent.trim()));
    const links = [...dialog.querySelectorAll("a[href]")];
    let row;
    for (const a of links) {
      if (stop && (stop.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
      if (!visible(a)) continue;
      const target = new URL(a.href, location.href);
      const name = a.innerText.trim().toLowerCase();
      if (target.origin === location.origin && /^[a-z0-9._]{1,30}$/.test(name) &&
          name !== owner && target.pathname.toLowerCase() === "/" + name + "/") {
        names.add(name);
        row = a;
      }
    }
    const scroller = [...dialog.querySelectorAll("div")].find(el =>
      el.scrollHeight > el.clientHeight + 2 && el.clientHeight > 90 &&
      (!row || el.contains(row)) && /auto|scroll/.test(getComputedStyle(el).overflowY));
    const height = scroller?.scrollHeight || 0;
    const bottom = !scroller || scroller.scrollTop + scroller.clientHeight >= height - 2;
    const busy = [...dialog.querySelectorAll('[role="progressbar"],[aria-busy="true"]')].some(visible);
    if (!await progress(names.size)) throw Error("Scan cancelled.");
    stable = bottom && !busy && names.size === lastSize && lastHeight === height ? stable + 1 : 0;
    if (stable >= 4 && names.size >= count && names.size > 0) {
      // The owner's visible rows can outnumber Instagram's cached profile
      // count. Require independent confirmation from the row actions then.
      const confirmed = [...dialog.querySelectorAll('button,[role="button"]')]
        .filter(el => visible(el) && el.innerText.trim() === "Remove").length;
      if (names.size !== count && confirmed !== names.size) break;
      return {handle:owner, count, followers:[...names].sort(), confirmed};
    }
    if (stable >= 12) break;
    lastHeight = height;
    lastSize = names.size;
    if (scroller && !bottom) scroller.scrollTop += Math.max(100, Math.floor(scroller.clientHeight * 0.85));
    await pause(bottom ? 1000 : 550);
  }
  throw Error("Instagram returned " + names.size + " usernames for a count of " + count + ". The list couldn’t be verified. No sync was saved.");
}
