import { useState, useEffect, useRef } from "react";
import { ArrowRight, Check, ChevronDown, Clipboard, Copy, FileUp, LoaderCircle, X } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { changes, pastedList, type Profile, type Snapshot } from "./history.ts";
import { isMac, shortcuts } from "./platform.ts";

export type Draft = { tab: "export" | "paste"; paths?: string[] };
export function describe(err: unknown) {
  return err instanceof Error ? err.message : String(err);
}

function localTime(at: number) {
  return new Date(at - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(0,19);
}

export function SyncDialog({profile, initial, close, commit}: {
  profile: Profile; initial: Draft; close: () => void; commit: (s: Snapshot) => void;
}) {
  const [tab, setTab] = useState(initial.tab);
  const [text, setText] = useState("");
  const [list, setList] = useState<string[]|null>(null);
  const [error,setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [when, setWhen] = useState("");
  const [verified, setVerified] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const last = profile.snapshots.at(-1);
  const count = profile.countLabel?.replaceAll(",","");
  const expected = count && /^\d+$/.test(count) ? Number(count) : null;
  const delta = list && last && changes(last.followers,list);
  const canCommit = list && verified;

  function review(names: string[]) {
    setList(names);
    setError("");
    setVerified(false);
  }
  function parse(value: string) {
    try {
      review(pastedList(value));
    } catch (e) { setError(describe(e)); }
  }
  async function load(paths?: string[]) {
    setBusy(true);
    setError("");
    try {
      const files = paths ?? await open({multiple:true, title:"Select one ZIP or all followers files", filters:[
        {name:"Instagram followers",extensions:["zip","json","html","htm"]}]});
      if (files?.length) review(await invoke<string[]>("read_export",{paths:files}));
    } catch (e) { setError(describe(e)); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    ref.current?.showModal();
    if (initial.paths) void load(initial.paths);
  }, []);
  const at = when ? new Date(when).getTime() : Date.now();
  function submit() {
    if (!list || !canCommit) return;
    if (!Number.isFinite(at) || at <= (last?.at ?? 0) || at > Date.now()) {
      setError("Enter a time after the last sync and no later than now.");
      return;
    }
    commit({followers:list, at:when ? at : Date.now(), source:tab});
  }
  return <dialog ref={ref} onCancel={close} aria-label="Add follower usernames">
    <div className="flex">
      <h2>{list ? "Review usernames" : "Add follower usernames"}</h2><div className="spacer"/>
      <button className="icon" aria-label="Close dialog" onClick={close}><X/></button>
    </div>
    <p className="hint">@{profile.handle} · {last ? "Sync " + (profile.snapshots.length + 1) : "First sync"}</p>
    {!list ? <>
      <div className="segments modes">
        {(["export","paste"] as const).map((id,i) => <button key={id} disabled={busy}
          onClick={() => {setTab(id); setText(""); setError("");}} aria-pressed={tab === id}>{["Instagram export","Paste list"][i]}</button>)}
      </div>
      {tab === "export" ? <>
        <p>Choose your Instagram ZIP or all the <strong>followers_1, followers_2…</strong> files from the same export.</p>
        <button className="fileButton" disabled={busy} onClick={() => load()}>
          {busy ? <LoaderCircle className="spin"/> : <FileUp/>} {busy ? "Reading…" : "Choose ZIP, JSON or HTML"}
        </button>
        <details><summary>How to get an export <ChevronDown/></summary>
          <p>In Instagram’s Accounts Center, open Your information and permissions. Export Followers and following to your device. Choose All time and JSON or HTML.</p>
        </details>
      </> : <>
        <p>Paste a complete list, one username or Instagram profile URL per line.</p>
        <textarea value={text} autoFocus onChange={e => setText(e.target.value)}
          aria-label="Usernames" rows={7} spellCheck={false} placeholder="@username"/>
        <div className="actions"><button className="primary" onClick={() => parse(text)} disabled={!text.trim()}>
          <Clipboard/>Review usernames</button></div>
      </>}
    </> : <>
      <div className="review">
        <h3>{list.length.toLocaleString()} followers</h3>
        {delta && <span className="hint">{delta.followed.length} followed · {delta.unfollowed.length} unfollowed</span>}
        <div className="preview">{list.slice(0,100).map(s => <span key={s}>@{s}</span>)}{list.length > 100 && <span>+{list.length - 100} more</span>}</div>
      </div>
      <label className="setting">Snapshot time
        <input aria-label="Snapshot time" type="datetime-local" step="1" value={when || localTime(at)}
          max={localTime(Date.now())} onChange={e => setWhen(e.target.value)}/></label>
      {expected !== null && list.length !== expected &&
        <p className="warning">The last public count was {profile.countLabel}. Check the date and make sure no files are missing.</p>}
      <label className="verify"><input type="checkbox" checked={verified} onChange={e => setVerified(e.target.checked)}/>
        This is the complete list for @{profile.handle}.</label>
      <div className="actions"><button onClick={() => {setList(null);setError("");}}>Back</button>
        <button className="primary" disabled={!canCommit} onClick={submit}>
          {last ? "Add sync" : "Set baseline"}{last ? <ArrowRight/> : <Check/>}</button></div>
    </>}
    {error && <p role="alert" className="error">{error}</p>}
  </dialog>;
}

export function Setup({enabled,close,choose,hasProfile}:{
  enabled:boolean; close:()=>void; choose:(on:boolean)=>void; hasProfile:boolean;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  const [path,setPath] = useState("");
  const [error,setError] = useState("");
  const [copied,setCopied] = useState(false);
  useEffect(()=>{
    panel.current?.showModal();
    invoke<string>("prepare_browser").then(setPath).catch(e=>setError(describe(e)));
  },[]);
  return <dialog ref={panel} onCancel={close} aria-label="Browser setup">
    <div className="flex"><h2>Browser setup</h2><div className="spacer"/>
      <button className="icon" aria-label="Close setup" onClick={close}><X/></button></div>
    <p>Stalkxr Capture scrolls the Followers list in a background tab. It uses your browser’s current Instagram session. Instagram may restrict the signed-in account for automated collection, even on smaller lists.</p>
    <ol>
      <li>In your default browser, open <strong>chrome://extensions</strong> or <strong>edge://extensions</strong> and enable Developer mode.</li>
      <li>Click <strong>Load unpacked</strong> and choose this folder. {isMac && <>Press <strong>⇧⌘G</strong> in the file picker and paste the path below. </>}If already installed, click Reload on Stalkxr Capture.</li>
    </ol>
    <div className="path flex"><span>{path}</span>
      <button className="icon" disabled={!path} title="Copy folder path" onClick={async()=>{
        try { await navigator.clipboard.writeText(path); setCopied(true); }
        catch { setError("Select the folder path and press "+shortcuts.copy+"."); }
      }}>{copied ? <Check/> : <Copy/>}</button></div>
    <p className="hint">{isMac && "Make Chrome or Edge your default browser. Safari can’t load this extension. "}Use the browser profile where Followers is visible in English. Stalkxr never asks for passwords or reads cookies. Only sync accounts you have permission to track.</p>
    {error && <p className="error">{error}</p>}
    <div className="actions">
      {enabled && <button onClick={()=>choose(false)}>Turn off browser sync</button>}
      <button className="primary" disabled={!path} onClick={()=>choose(true)}>{hasProfile ? "Sync now" : "Enable browser sync"}<ArrowRight/></button>
    </div>
  </dialog>;
}
