export type Source = "export" | "paste" | "public" | "capture" | "daily";
export type Snapshot = { at: number; source: Source; followers: string[] };
export type Profile = {
  format: "stalkxr"; version: 1; handle: string; snapshots: Snapshot[];
  displayName?: string; countLabel?: string;
};
export type Range = { from: number; to: number };

export function handleOf(value: string) {
  const name = value.trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(name) || name.includes("..") || name.startsWith(".") || name.endsWith(".")) {
    throw new Error("Enter a valid Instagram username using letters, numbers, underscores or periods.");
  }
  return name;
}

export function pastedList(text: string) {
  const lines = text.split(/[\n,;]+/).map(line => line.trim()).filter(Boolean);
  if (!lines.length) throw new Error("Paste one username per line.");
  const names = lines.map((line, i) => {
    try {
      return handleOf(line.replace(/^https?:\/\/(?:www\.)?instagram\.com\/(?:_u\/)?([^/?#]+)\/?(?:[?#].*)?$/i, "$1"));
    } catch {
      throw new Error("Check entry " + (i + 1) + ". Use one Instagram username or profile URL per line.");
    }
  });
  return [...new Set(names)].sort();
}

export function newProfile(handle: string): Profile {
  return { format: "stalkxr", version: 1, handle: handleOf(handle), snapshots: [] };
}

export function append(profile: Profile, snapshot: Snapshot): Profile {
  const last = profile.snapshots.at(-1);
  if (!Number.isSafeInteger(snapshot.at) || snapshot.at <= (last?.at ?? 0) || snapshot.at > 8640000000000000) {
    throw new Error("Choose a date and time after the last sync.");
  }
  return { ...profile, snapshots: [...profile.snapshots, snapshot] };
}

export function parseProfile(text: string): Profile {
  try {
    const file = JSON.parse(text);
    if (file.format !== "stalkxr" || file.version !== 1 || !Array.isArray(file.snapshots)) {
      throw new Error();
    }
    const profile = newProfile(file.handle);
    for (const prop of ["displayName","countLabel"] as const) {
      if (file[prop] === undefined) continue;
      if (typeof file[prop] !== "string" || file[prop].length > 200) throw new Error();
      profile[prop] = file[prop];
    }
    let previous = 0;
    for (const { at, source, followers } of file.snapshots) {
      if (!Number.isSafeInteger(at) || at <= previous || at > 8640000000000000 ||
          !["export", "paste", "public", "capture", "daily"].includes(source) || !Array.isArray(followers)) throw new Error();
      const names = followers.map(handleOf);
      if (new Set(names).size !== names.length) throw new Error();
      profile.snapshots.push({ at, source, followers: names.sort() });
      previous = at;
    }
    return profile;
  } catch {
    throw new Error("This isn’t a valid Stalkxr v1 profile. Open a different .stalkxr file.");
  }
}

export function latest(n: number): Range {
  return { from: Math.max(0, n - 2), to: n - 1 };
}

export function canPick(index: number, count: number, start: number | null) {
  return index >= 0 && index < count && (start === null ? index < count - 1 : index > start);
}

export function changes(before: string[], after: string[]) {
  const a = new Set(before);
  const b = new Set(after);
  return { followed: after.filter(name => !a.has(name)), unfollowed: before.filter(name => !b.has(name)) };
}

export function compare(profile: Profile, { from, to }: Range) {
  const n = profile.snapshots.length;
  if (!canPick(from, n, null) || !canPick(to, n, from)) {
    throw new Error("Select an earlier sync and then a later sync.");
  }
  const start = profile.snapshots[from], end = profile.snapshots[to];
  return changes(start.followers, end.followers);
}

export function example() {
  let profile = newProfile("studio.sample");
  const base = ["pixel.day", "cloud_ink", "jules.jpeg", "leo.studio", "faded.35mm", "nova___", "sora_82", "chapter.14", "slow.signal", "quietform"];
  const lists = [
    base,
    [...base.slice(1), "linea.d", "grain.32"],
    [...base.slice(2), "linea.d", "grain.32", "pete.mov", "softmono", "min.tran"],
    [...base.slice(2), "grain.32", "pete.mov", "softmono", "cass.codes", "felix.film"],
    [...base.slice(5), "grain.32", "pete.mov", "cass.codes", "felix.film", "aya.park", "eden.zip", "kai__o", "river.fm", "yuri.jpg", "mono.04"],
  ];
  lists.forEach((list, i) => {
    const time = new Date();
    time.setDate(time.getDate() - (5 - i) * 3);
    time.setHours(9 + i * 2, 12 + i, 0, 0);
    profile = append(profile, { at: time.getTime(), source: "export", followers: list.sort() });
  });
  return profile;
}
