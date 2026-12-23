#!/usr/bin/env node
// Measures the law in CLAUDE.md: do corners share a centre, is text centred and in line, does anything crowd or hang out.
//
//   node ui-measure.mjs <url> [--click "<selector>"]... [--type "<selector>=<text>"]... [--root "<selector>"] [--shot out.png] [--size 1280x800]
//
// --click opens what is to be measured (repeat it for each step); --type "<selector>=<text>" fills a field, so buttons
// that wait for text are drawn; both run in the order given. --root limits it to one window or panel.
// Exit code 1 if anything FAILs. A LOOK line is for judgement: open the screenshot there. Needs Playwright.
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

/** Runs in the page, so it takes nothing from outside but its argument. */
export function measure(rootSelector) {
  const out = [], r1 = (n) => Math.round(n * 10) / 10;
  const root = rootSelector ? document.querySelector(rootSelector) : document.body;
  if (!root) return [{ level: "FAIL", rule: "root", what: `nothing matches ${rootSelector}` }];
  const name = (e) => `${e.tagName.toLowerCase()}${typeof e.className === "string" && e.className.trim() ? `.${e.className.trim().split(/\s+/).join(".")}` : ""}${e.textContent.trim() ? ` "${e.textContent.trim().replace(/\s+/g, " ").slice(0, 28)}"` : ""}`;
  const say = (level, rule, e, text) => out.push({ level, rule, what: `${name(e)}: ${text}` });
  const clear = (c) => c === "transparent" || /[,/]\s*0(\.0+)?%?\)$/.test(c);
  const css = new Map(), style = (e) => css.get(e) ?? (css.set(e, getComputedStyle(e)), css.get(e));
  const shown = (e) => { const s = style(e), b = e.getBoundingClientRect(); return b.width > 1 && b.height > 1 && s.visibility === "visible" && +s.opacity > 0.05 && !e.closest("details:not([open]) > :not(summary)") && (!e.checkVisibility || e.checkVisibility()); };
  /** Something with an edge the eye can see: a fill, a border or a shadow. */
  const edged = (e) => { const s = style(e); return !clear(s.backgroundColor) || s.backgroundImage !== "none" || (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none" && !clear(s.borderTopColor)) || s.boxShadow !== "none"; };
  const CORNERS = [["TopLeft", "left", "top"], ["TopRight", "right", "top"], ["BottomRight", "right", "bottom"], ["BottomLeft", "left", "bottom"]];
  const radius = (e, k) => { const b = e.getBoundingClientRect(), v = style(e)[`border${k}Radius`]; const n = v.includes("%") ? parseFloat(v) / 100 * Math.min(b.width, b.height) : parseFloat(v); return Math.min(n, b.width / 2, b.height / 2); };
  const inset = (o, i, side) => (side === "left" || side === "top" ? i[side] - o[side] : o[side] - i[side]);
  const pen = document.createElement("canvas").getContext("2d");
  /** Each line of an element's text as its letters stand (cap height to baseline), not as its line box. */
  const lines = (e) => {
    const found = [], walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const t = walk.currentNode, p = t.parentElement;
      if (!t.data.trim() || !shown(p) || /^(SCRIPT|STYLE|OPTION)$/.test(p.tagName)) continue;
      const s = style(p), g = document.createRange(); g.selectNodeContents(t);
      pen.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      const m = pen.measureText("H");
      for (const b of g.getClientRects()) if (b.width > 1) found.push({ left: b.left, right: b.right, top: b.top + m.fontBoundingBoxAscent - m.actualBoundingBoxAscent, bottom: b.top + m.fontBoundingBoxAscent, el: p, size: parseFloat(s.fontSize) });
    }
    return found;
  };
  const rowsOf = (ls) => { let n = 0, last = -1e9; for (const l of [...ls].sort((a, b) => a.bottom - b.bottom)) if (l.top > last) { n++; last = l.bottom; } return n; };
  const all = [root, ...root.querySelectorAll("*")].filter((e) => !e.closest("svg svg, svg *") && shown(e));
  const scrolls = (e) => /auto|scroll|hidden|clip/.test(style(e).overflowX + style(e).overflowY);
  const boxes = all.filter((e) => edged(e) && e.tagName !== "svg");

  /** How far a window's buttons keep from its corners, if one sits in a corner and shares its centre. */
  const gapOf = (o) => {
    const O = o.getBoundingClientRect();
    for (const e of all) if (e !== o && o.contains(e) && e.matches("button, [role=button], a")) for (const [k, h, v] of CORNERS) { const b = e.getBoundingClientRect(), x = inset(O, b, h), y = inset(O, b, v); if (x > 0 && Math.abs(x - y) <= 1 && Math.abs(radius(o, k) - radius(e, k) - x) <= 1) return x; }
    return 0;
  };

  for (const o of boxes) {
    const O = o.getBoundingClientRect(), inner = boxes.filter((e) => e !== o && o.contains(e));
    for (const [k, h, v] of CORNERS) {
      const R = radius(o, k);
      if (R < 3) continue;
      // The thing that sits in this corner: the nearest one inside, unless something else rounded holds it.
      const near = inner.map((e) => { const b = e.getBoundingClientRect(); return { e, r: radius(e, k), h: inset(O, b, h), v: inset(O, b, v) }; })
        .filter((x) => x.r >= 3 && x.h >= 0.5 && x.v >= 0.5 && x.h <= 40 && x.v <= 40 && !inner.some((m) => m !== x.e && m.contains(x.e) && radius(m, k) >= 3))
        .sort((a, b) => a.h + a.v - b.h - b.v)[0];
      if (near) {
        const { e, r, h: x, v: y } = near, bites = Math.min(x, y) <= R;
        if (bites && Math.abs(x - y) > 1 && Math.max(x, y) <= 2 * Math.min(x, y) + 4) say("FAIL", "corner", e, `in the ${k} corner of ${name(o)} it is ${r1(x)} px from the side and ${r1(y)} px from the ${v}`);
        else if (bites && Math.abs(x - y) <= 1 && Math.abs(R - r - x) > 1) say("FAIL", "corner", e, `not concentric with the ${k} corner of ${name(o)}: that radius is ${r1(R)}, this one ${r1(r)} at ${r1(x)} px, so it should be ${r1(r + x)}`);
        else if (!bites && Math.abs(x - y) <= 1) say("FAIL", "corner", e, `sits ${r1(x)} px into the ${k} corner of ${name(o)} (radius ${r1(R)}); one centre would need ${r1(r + x)}, or a smaller inset`);
      }
      // Letters in a round corner stand as far from the curve as the buttons do in theirs: nearer is crowded, further is
      // an empty corner. Without a button to go by, they only have to clear the curve.
      const t = lines(o).filter((l) => !inner.some((m) => m.contains(l.el))).map((l) => ({ l, h: inset(O, l, h), v: inset(O, l, v) })).filter((q) => q.h >= 0 && q.v >= 0 && q.h < R + 12 && q.v < R + 12).sort((a, b) => a.h + a.v - b.h - b.v)[0];
      if (t && R < Math.min(O.width, O.height) / 2 - 0.5) {
        const inCurve = t.h < R && t.v < R, side = Math.min(t.h, t.v), toCurve = inCurve ? R - Math.hypot(R - t.h, R - t.v) : side, gap = gapOf(o);
        const at = `${r1(t.h)} px from the side, ${r1(t.v)} px from the ${v}, ${r1(toCurve)} px from the curve`;
        if (gap ? toCurve < gap - 2 : inCurve && toCurve < 0.7 * side) say("FAIL", "text corner", t.l.el, `crowds the ${k} corner of ${name(o)}: ${at}`);
        else if (gap && v === "top" && (toCurve > gap + 2 || Math.abs(t.h - t.v) > 2)) say("FAIL", "text corner", t.l.el, `leaves the ${k} corner of ${name(o)} empty: ${at}; the buttons there keep ${r1(gap)} px, so it should be about ${r1(R - (R - gap) / Math.SQRT2)} px from both`);
      }
    }
    // Nothing hangs out of a box that doesn't scroll.
    if (!scrolls(o)) for (const l of lines(o)) { const past = Math.max(O.left - l.left, l.right - O.right, O.top - l.top, l.bottom - O.bottom); if (past > 0.5 && style(l.el).position !== "fixed" && l.el.offsetParent) say("FAIL", "overhang", l.el, `text runs ${r1(past)} px past the edge of ${name(o)}`); }
  }

  // What is in a button, tab or pill sits in its middle.
  for (const e of all.filter((x) => edged(x) && (x.matches("button, [role=button], [role=tab], a") || radius(x, "TopLeft") >= x.getBoundingClientRect().height / 2 - 0.5) && !x.querySelector("input, select, textarea, button") && !x.matches("input, select, textarea"))) {
    const s = style(e), b = e.getBoundingClientRect(), parts = [...lines(e), ...[...e.querySelectorAll("svg, img")].filter(shown).map((i) => i.getBoundingClientRect())];
    if (!parts.length || b.height > 60 || /left|start/.test(s.textAlign) && s.display !== "flex" && s.display !== "inline-flex" && b.width > 200) continue;
    const L = Math.min(...parts.map((p) => p.left)) - b.left, R = b.right - Math.max(...parts.map((p) => p.right)), T = Math.min(...parts.map((p) => p.top)) - b.top, B = b.bottom - Math.max(...parts.map((p) => p.bottom));
    const label = e.matches("button, [role=button], [role=tab], a") ? "FAIL" : "LOOK";
    // A button's text is centred unless someone chose left: then it is a list row, which only needs its height right.
    const row = e.tagName === "BUTTON" && /left|start/.test(s.textAlign);
    if (Math.abs(L - R) > 1.5 && !row && !(s.justifyContent.includes("between") || b.width > 200)) say(label, "centre", e, `${r1(L)} px on the left, ${r1(R)} px on the right`);
    if (Math.abs(T - B) > 2) say(label, "centre", e, `${r1(T)} px above, ${r1(B)} px below`);
  }

  // Things that nearly line up: the same column, one to three pixels out.
  for (const p of all) {
    const kids = [...p.children].filter(shown);
    if (kids.length < 2 || kids.length > 40) continue;
    // Where each starts to the eye: its own edge if it has one, else its first letter or box.
    const starts = (e) => (edged(e) ? e.getBoundingClientRect().left : Math.min(...lines(e).map((l) => l.left), ...boxes.filter((x) => e.contains(x)).map((x) => x.getBoundingClientRect().left)));
    const middle = /center|end|right/.test(style(p).alignItems + style(p).textAlign + style(p).justifyItems);
    const L = middle ? [] : kids.map((e) => ({ e, x: starts(e), y: e.getBoundingClientRect().top })).filter((a) => Number.isFinite(a.x)), stacked = L.every((a, i) => !i || a.y > L[i - 1].y + 2);
    if (stacked) for (const a of L.slice(1)) { const d = Math.abs(a.x - L[0].x); if (d > 0.6 && d <= 3) say("FAIL", "column", a.e, `starts ${r1(d)} px off ${name(L[0].e)} above it`); }
    // One label on two lines among neighbours on one.
    const rows = kids.filter((e) => e.matches("button, [role=button], [role=tab]")).map((e) => ({ e, n: rowsOf(lines(e)) }));
    if (rows.length > 2) { const odd = rows.filter((x) => x.n > 1), one = rows.filter((x) => x.n === 1); if (odd.length && one.length > odd.length * 2) for (const x of odd) say("FAIL", "wrap", x.e, "its label takes two lines, its neighbours' take one"); }
  }
  const seen = new Set();
  return out.filter((x) => { const k = x.rule + x.what; return !seen.has(k) && seen.add(k); });
}

async function main() {
  const args = process.argv.slice(2), url = args[0], many = (f) => args.flatMap((a, i) => (a === f ? [args[i + 1]] : [])), one = (f, d) => many(f)[0] ?? d;
  if (!url || url.startsWith("--")) { console.error('usage: node ui-measure.mjs <url> [--click "<selector>"]... [--root "<selector>"] [--shot out.png] [--size 1280x800]'); process.exit(2); }
  let pw;
  try { pw = createRequire(import.meta.url)("playwright"); } catch { try { pw = await import("playwright"); } catch { console.error("Playwright isn't installed here (npm i -D playwright)."); process.exit(2); } }
  const [width, height] = one("--size", "1280x800").split("x").map(Number);
  const b = await pw.chromium.launch();
  try {
    const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
    await p.goto(url); await p.waitForTimeout(1500);
    for (const [i, a] of args.entries()) {
      const v = args[i + 1];
      if (a === "--click") await p.locator(v).first().click();
      else if (a === "--type") await p.locator(v.slice(0, v.lastIndexOf("="))).first().fill(v.slice(v.lastIndexOf("=") + 1));
      else continue;
      await p.waitForTimeout(400);
    }
    if (one("--shot")) await p.screenshot({ path: one("--shot") });
    const found = await p.evaluate(measure, one("--root", null)), fails = found.filter((x) => x.level === "FAIL").length;
    for (const x of found.sort((a, c) => a.level.localeCompare(c.level))) console.log(`${x.level}  ${x.rule}  ${x.what}`);
    console.log(`${fails} to fix, ${found.length - fails} to look at`);
    process.exitCode = fails ? 1 : 0;
  } finally { await b.close(); }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
