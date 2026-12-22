import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, ChevronLeft, ChevronRight, Copy, Search, UserMinus, UserPlus, Users, X } from "lucide-react";
import { canPick, compare, latest, type Profile, type Range, type Snapshot } from "./history.ts";

const date = new Intl.DateTimeFormat("en", { day: "numeric", month: "short" });
const time = new Intl.DateTimeFormat("en-GB", { hour:"2-digit", minute:"2-digit" });

export function Avatar({ name }: { name: string }) {
  // A local, deterministic mark for each handle. No profile image requests.
  let hash = 0;
  for (const char of name) hash = ((hash * 31) + char.charCodeAt(0)) >>> 0;
  return <svg className="avatar" viewBox="0 0 40 40" aria-hidden="true">
    <g transform={`rotate(${hash % 360} 20 20)`} fill="none" stroke="currentColor" strokeWidth="1.2">
      {Array.from({ length: 10 }, (_, i) =>
        <ellipse key={i} cx={14 + hash % 13} cy={i * 1.4 + 8} rx={i * 2.8 + 4} ry={5 + i * (1 + hash % 4) * .55}/>
      )}
    </g>
  </svg>;
}

function Timeline({ items, range, onChange }: { items: Snapshot[]; range: Range; onChange: (r: Range) => void }) {
  const [start, setStart] = useState<number|null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const n = items.length;
  const from = start ?? range.from;
  const to = start === null ? range.to : -1;
  useEffect(() => {
    const node = strip.current;
    if (node) node.scrollLeft = node.scrollWidth;
  }, [n]);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setStart(null); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);
  const select = (r: Range) => {
    setStart(null);
    onChange(r);
    const node = strip.current;
    if (node) node.scrollLeft = node.scrollWidth;
  };
  return <section className="timeline" aria-label="Compare syncs">
    <div className="flex">
      <h2>Timeline</h2>
      <span className="hint" aria-live="polite">{start === null ? "Choose a starting sync" : "Choose a sync after " + (start + 1)}</span>
      <div className="spacer"/>
      {start !== null ? <button className="plain small" onClick={() => setStart(null)}>Cancel</button> :
        <div className="segments">
          <button aria-pressed={from === n-2 && to === n-1} onClick={() => select(latest(n))}>Last sync</button>
          {n > 2 && <button aria-pressed={from === 0 && to === n-1} onClick={() => select({from:0,to:n-1})}>Since first</button>}
        </div>}
      {n > 6 && <div className="arrows">
        <button className="icon" aria-label="Earlier syncs" onClick={() => strip.current?.scrollBy({left:-340,behavior:"smooth"})}><ChevronLeft/></button>
        <button className="icon" aria-label="Later syncs" onClick={() => strip.current?.scrollBy({left:340,behavior:"smooth"})}><ChevronRight/></button>
      </div>}
    </div>
    <div className="strip" ref={strip}>
      {items.map((s, i) => {
        const picked = i === from || i === to;
        const disabled = !canPick(i, n, start);
        const label = "Sync " + (i+1) + (s.source === "daily" ? " · Daily sync" : "") + " · " + new Date(s.at).toLocaleString() + " · " + s.followers.length.toLocaleString() + " followers";
        return <button key={s.at} title={label} aria-label={label} aria-pressed={picked}
          disabled={disabled} data-linked={i >= from && i < to}
          onClick={() => start === null ? setStart(i) : (setStart(null), onChange({from:start,to:i}))}>
          <b>{i + 1}</b>
          <span>{date.format(s.at)} <small>{time.format(s.at)}</small></span>
        </button>;
      })}
    </div>
  </section>;
}

function List({ title, names, query, empty, kind }: {
  title: string; names: string[]; query: string; empty: string; kind: "plus" | "minus" | "all"
}) {
  const [limit, setLimit] = useState(100);
  const [copied, setCopied] = useState("");
  const filtered = query ? names.filter(name => name.includes(query)) : names;
  const Icon = kind === "plus" ? UserPlus : kind === "minus" ? UserMinus : Users;
  async function copy(user: string) {
    try {
      await navigator.clipboard.writeText("@" + user);
      setCopied(user);
      setTimeout(() => setCopied(""), 1200);
    } catch { setCopied("error"); }
  }
  return <section className={"list " + kind}>
    <div className="listHead flex"><Icon/><h2>{title}</h2><b>{filtered.length.toLocaleString()}</b></div>
    {filtered.length === 0 ?
      <div className="noResults"><Icon/><span>{query ? "No matching usernames" : empty}</span></div> :
      <div className="rows" key={query} tabIndex={0} role="list" aria-label={title}>
        {filtered.slice(0, limit).map(name => <div key={name} className="user" role="listitem">
          <Avatar name={name}/><span>@{name}</span>
          <button className="icon" title="Copy username" aria-label={"Copy @" + name} onClick={() => copy(name)}>
            {copied === name ? <Check/> : <Copy/>}
          </button>
        </div>)}
        {filtered.length > limit && <button className="plain more" onClick={() => setLimit(limit + 100)}>Show more</button>}
        {copied === "error" && <small>Select a username to copy it manually.</small>}
      </div>}
  </section>;
}

export function Board({ profile }: {profile: Profile}) {
  const items = profile.snapshots;
  const n = items.length;
  const [range, setRange] = useState(latest(n));
  const [all, setAll] = useState(n === 1);
  const [search, setSearch] = useState("");
  const results = useMemo(() => n > 1 ? compare(profile, range) : null, [profile, range, n]);
  const query = search.trim().replace(/^@/,"").toLowerCase();
  return <>
    {n > 1 && <Timeline items={items} range={range} onChange={r => {setRange(r); setAll(false); setSearch("");}}/>}
    <div className="controls flex">
      {n === 1 ? <div className="flex"><span className="status"><Check/>Baseline</span>
        <span className="hint">Sync again to see changes.</span></div> :
        <>
          <div className="tabs">
            <button aria-pressed={!all} onClick={() => setAll(false)}>Changes</button>
            <button aria-pressed={all} onClick={() => setAll(true)}>Followers</button>
          </div>
          <span className="hint interval">
            {!all && <>Sync {range.from + 1} <ArrowRight/></>} Sync {range.to + 1}
          </span>
        </>}
      <div className="spacer"/>
      <label className="well search"><Search/>
        <input aria-label="Search usernames" placeholder="Search usernames" value={search} onChange={e => setSearch(e.target.value)}/>
        {search && <button className="icon" aria-label="Clear search" onClick={() => setSearch("")}><X/></button>}
      </label>
    </div>
    <div className="lists" key={range.from + "-" + range.to}>
      {all || !results ? <List title="Followers" kind="all" names={items[range.to].followers} query={query} empty="No followers in this sync"/> :
        <>
          <List title="Followed" kind="plus" names={results.followed} query={query} empty="No new followers"/>
          <List title="Unfollowed" kind="minus" names={results.unfollowed} query={query} empty="No unfollows"/>
        </>}
    </div>
  </>;
}
