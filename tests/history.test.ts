import test from "node:test";
import assert from "node:assert/strict";

test("daily snapshots reopen and compare against a manual sync", () => {
  const base = append(newProfile("demo"), {at:1,source:"capture",followers:["a","b"]});
  const p = append(base, {at:2,source:"daily",followers:["a","c"]});
  const loaded = parseProfile(JSON.stringify(p));
  assert.equal(loaded.snapshots[1].source, "daily");
  assert.deepEqual(compare(loaded,latest(2)),{followed:["c"],unfollowed:["b"]});
});
import { append, canPick, compare, example, latest, newProfile, parseProfile, pastedList } from "../src/history.ts";

test("the first sync is a baseline, including an empty follower list", () => {
  const p = append(newProfile("@Demo"), {at: 1, source:"export", followers: []});
  assert.equal(p.handle, "demo");
  assert.throws(() => compare(p, latest(1)));
  const next = append(p, { at: 2, source: "public", followers: ["a"] });
  assert.deepEqual(compare(next, latest(2)), { followed: ["a"], unfollowed: [] });
  assert.equal(p.snapshots.length, 1);
});

test("pick 3 of 5, then only 4 and 5 are available", () => {
  const p = example();
  assert.deepEqual([0,1,2,3,4].map(i => canPick(i, 5, 2)), [false,false,false,true,true]);
  assert.throws(() => compare(p, {from: 2, to: 2}));
  assert.throws(() => compare(p, {from: 2, to: 1}));
  assert.throws(() => compare(p, {from: 2, to: 5}));
  assert.deepEqual(latest(5), {from:3, to:4});
  assert.equal(compare(p, {from:2, to:4}).unfollowed.includes("min.tran"), true);
  assert.equal(compare(p, latest(5)).unfollowed.includes("min.tran"), false);
});

test("long intervals compare endpoints, including re-follows", () => {
  let p = newProfile("demo");
  for (const followers of [["a","b"],["c"],["a","d"]]) {
    p = append(p, {at:p.snapshots.length + 1, followers, source:"paste"});
  }
  assert.deepEqual(compare(p,{from:0,to:2}), {followed:["d"],unfollowed:["b"]});
  assert.deepEqual(compare(p,latest(3)), {followed:["a","d"],unfollowed:["c"]});
  assert.throws(() => append(p, p.snapshots[2]));
});

test("profiles round trip and reject damaged or out-of-order data", () => {
  const p = example();
  const content = JSON.stringify(p);
  assert.deepEqual(parseProfile(content), p);
  assert.throws(() => parseProfile(content.slice(0,-1)));
  assert.throws(() => parseProfile(JSON.stringify({...p, version: 99})));
  assert.throws(() => parseProfile(JSON.stringify({...p, snapshots: [...p.snapshots].reverse()})));
  p.snapshots[0].followers.push("bad name");
  assert.throws(() => parseProfile(JSON.stringify(p)));
});

test("handles are case insensitive and invalid paste entries block sync", () => {
  assert.deepEqual(pastedList("@Me,\nme\nhttps://www.instagram.com/_u/a.b/?a=1"), ["a.b","me"]);
  assert.throws(() => pastedList(""));
  assert.throws(() => pastedList("john\nDisplay Name"));
  assert.throws(() => newProfile("../example"));
});
