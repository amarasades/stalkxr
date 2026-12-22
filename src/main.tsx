import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { ArrowRight, AtSign, BookOpen, Check, ChevronDown, FilePlus2, FileUp, FolderOpen, LoaderCircle, LockKeyhole, Minus, Plus, Save, ScanEye, Square, Users, X } from "lucide-react";
import { append, example, newProfile, parseProfile, type Profile, type Snapshot } from "./history.ts";
import { Avatar, Board } from "./board.tsx";
import { SyncButton } from "./SyncButton.tsx";
import { preferred,type Method } from "./methods.ts";
import { Clock3 } from "lucide-react";
import { DailyDialog,connectDrive,Results,type DriveReport } from "./daily.tsx";
import { describe, Setup, SyncDialog, type Draft } from "./sync.tsx";
import { isMac, shortcuts } from "./platform.ts";
import "@fontsource-variable/geist";
import "@fontsource-variable/outfit";
import "./tokens.css";
import "./styles.css";

const desktop = isTauri() ? getCurrentWindow() : null;
const fileFilter = [{name:"Stalkxr profile", extensions:["stalkxr"]}];
type FileRef = {path:string; revision:string};
type FileAction = "open-profile" | "save-profile" | "save-as";
type Result = {displayName:string; countLabel:string; followers:string[]|null};

function Mark() {
  return <svg className="mark" viewBox="0 0 1024 1024" fill="none" stroke="currentColor" strokeWidth="58" strokeLinejoin="round" aria-hidden="true">
    <path d="M512 103 866 308V716L512 921 158 716V308Z"/>
    <path d="M158 512Q512 85 866 512Q512 939 158 512Z"/><circle cx="512" cy="512" r="108"/>
  </svg>;
}

function Studio() {
  return <div className="studio" aria-hidden="true">
    <svg viewBox="0 0 460 460" fill="none">
      <g transform="rotate(-24 230 230)">
        {Array.from({length: 66},(_,i) =>
          <ellipse key={i} cx={230} cy={230} rx={192 - .68*i} ry={62 + .93*i}
            transform={"rotate(" + (i*2.7) + " 230 230)"}
            stroke="currentColor" strokeWidth=".87"/>)}
      </g>
    </svg>
    <div className="floatLabel joined"><Plus/>Followed</div>
    <div className="floatLabel left"><Minus/>Unfollowed</div>
  </div>;
}

function App() {
  const [handle, setHandle] = useState("");
  const [profile,setProfile] = useState<Profile|null>(null);
  const [sample, setSample] = useState(false);
  const [file, setFile] = useState<FileRef|null>(null);
  const [dirty,setDirty] = useState(false);
  const [busy,setBusy] = useState("");
  const [notice,setNotice] = useState("");
  const [draft,setDraft] = useState<Draft|null>(null);
  const [blur,setBlur] = useState(false);
  const [enabled,setEnabled] = useState(localStorage.getItem("browserSync") === "on");
  const [setup,setSetup] = useState(false);
  const [daily,setDaily] = useState(false);
  const [connected,setConnected]=useState(false);
  const [report,setReport]=useState<DriveReport|null>(null);
  const reportPanel=useRef<HTMLDialogElement>(null);
  useEffect(()=>{if(report)reportPanel.current?.showModal()},[report]);
  useEffect(()=>{
    if(!desktop||daily)return;
    let active=true;
    invoke<boolean>("google_connected").then(v=>{if(active)setConnected(v)}).catch(()=>{if(active)setConnected(false)});
    return ()=>{active=false};
  },[daily,busy]);
  const [reading,setReading] = useState(false);
  const [menu,setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const last = profile?.snapshots.at(-1);
  const count = profile?.snapshots.length ?? 0;
  const [generation,setGeneration] = useState(0);

  function replace(p: Profile|null, link:FileRef|null = null, demo=false) {
    setProfile(p); setFile(link); setDirty(false); setSample(demo);
    setDraft(null); setMenu(false); setNotice(""); setGeneration(v=>v+1);
    setHandle(p?.handle || "");
  }
  async function discard() {
    return !dirty || await ask("Discard unsaved changes to @" + profile?.handle + "?",{
      title:"Stalkxr",kind:"warning",okLabel:"Discard",cancelLabel:"Keep editing"});
  }
  async function work(label:string, action:()=>Promise<void>) {
    if (busy) return;
    setBusy(label); setNotice(""); setMenu(false);
    try { await action(); } catch (e) { setNotice(describe(e)); }
    finally { setBusy(""); }
  }
  async function openFile(path?:string) {
    const chosen = path ?? await open({filters:fileFilter, title:"Open profile"});
    if (!chosen) return;
    const { data,revision } = await invoke<{data:string;revision:string}>("read_profile",{path:chosen});
    const p = parseProfile(data);
    if (await discard()) replace(p,{path:chosen,revision});
  }
  async function persist(p:Profile, as=false) {
    const path = (!as && file?.path) || await save({filters:fileFilter, defaultPath:p.handle+".stalkxr",title:"Save profile"});
    if (!path) return;
    if (!path.toLowerCase().endsWith(".stalkxr")) throw new Error("Save with the .stalkxr extension.");
    const revision = await invoke<string>("write_profile",{path,data:JSON.stringify(p),expected:path === file?.path ? file.revision : null});
    setFile({path,revision}); setDirty(false);
  }
  async function record(p:Profile,snapshot:Snapshot) {
    const next = append(p,snapshot);
    setProfile(next); setDraft(null); setDirty(true);
    if (file) await persist(next);
  }
  async function scan(p:Profile) {
    setReading(true);
    setBusy("Connecting…");
    const unsubscribe = await listen<number>("scan-progress",e=>setBusy(e.payload.toLocaleString()+" collected"));
    try {
      const result = await invoke<{followers:string[];count:number}>("scan_browser",{handle:p.handle});
      await record({...p,countLabel:String(result.count)},{at:Date.now(),source:"capture",followers:result.followers});
    } finally { unsubscribe(); setReading(false); }
  }
  async function sync(p:Profile) {
    if (enabled) {
      if (!p.displayName && !p.snapshots.length) {
        const info = await invoke<Result>("check_public",{handle:p.handle}).catch(()=>null);
        if (info) {
          p = {...p,displayName:info.displayName,countLabel:info.countLabel};
          setProfile(p); setDirty(true);
        }
      }
      return scan(p);
    }
    const result = await invoke<Result>("check_public",{handle:p.handle});
    const next = {...p,displayName:result.displayName,countLabel:result.countLabel};
    if (result.followers !== null) {
      await record(next,{at:Date.now(),source:"public",followers:result.followers});
    } else {
      const updated = p.displayName !== next.displayName || p.countLabel !== next.countLabel;
      setProfile(next);
      if (updated) setDirty(true);
      if (p.snapshots.length) setNotice("Open Browser setup to sync usernames automatically, or choose Import file in Sync options. Your timeline is unchanged.");
      if (updated && file) await persist(next);
    }
  }
  async function checkDrive(p:Profile,link=false){
    if(link){
      if(!await ask("Google grants read access to all Drive files. Stalkxr downloads only follower JSON files from Instagram exports. Continue?",{title:"Connect Google Drive"}))return;
      await connectDrive(true);
      setConnected(true);
      localStorage.setItem("syncMethod."+p.handle,"drive");
    }
    const data=await invoke<DriveReport>("first_google",{handle:p.handle}).catch(async e=>{
      if(!link&&describe(e).includes("Connect Google Drive again")&&await ask("Google access expired. Reconnect now?",{title:"Google Drive"})){
        await connectDrive(true);
        return invoke<DriveReport>("first_google",{handle:p.handle});
      }
      throw e;
    });
    if(!data.names.length)throw new Error("No follower names in this delivery.");
    const previous=p.snapshots.at(-1);
    if(!previous){
      if(!await ask("Found "+data.names.length+" names in "+data.delivery+". Save as your baseline only if this is a complete All time list.",{title:"Review your first export",okLabel:"Save baseline"}))return;
      const next=append(p,{at:Date.now(),source:"export",followers:data.names});
      setProfile(next);setDirty(true);await persist(next);
      return;
    }
    const known=new Set(previous.followers);
    setReport({...data,baseline:known.size,additional:data.names.filter(name=>!known.has(name))});
  }
  function runMethod(m:Method){
    if(!profile)return;
    if(m==="file")return showDraft({tab:"export"});
    if(m==="drive")return void work("Checking Drive...",()=>checkDrive(profile));
    if(!enabled)return setSetup(true);
    void work("Connecting...",()=>sync(profile));
  }
  function start(offline=false) {
    void work("Fetching profile…",async () => {
      const p = newProfile(handle);
      replace(p);
      if (offline) setDraft({tab:"export"});
      else {
        const chosen=preferred(localStorage.getItem("syncMethod."+p.handle),enabled,connected);
        if(chosen==="drive"&&connected)await checkDrive(p);
        else if(chosen==="drive")setNotice("Connect Google Drive to check your export.");
        else if(chosen==="file"&&localStorage.getItem("syncMethod."+p.handle))setDraft({tab:"export"});
        else await sync(p);
      }
    });
  }
  function showDraft(d:Draft) {
    if (!profile) {
      try { replace(newProfile(handle)); }
      catch (e) { setNotice(describe(e)); return; }
    }
    setNotice(""); setDraft(d);
  }
  const blocked = !!(busy || draft || setup || daily || report);
  function fileAction(action:FileAction) {
    if (blocked) return;
    if (action==="open-profile") void work("Opening…",()=>openFile());
    else if (profile && !sample) void work("Saving…",()=>persist(profile,action==="save-as"));
  }
  const callbacks = useRef({dirty,busy,discard,work,openFile,showDraft,sample,blocked,fileAction});
  callbacks.current = {dirty,busy,discard,work,openFile,showDraft,sample,blocked,fileAction};
  const [pendingOpen, setPendingOpen] = useState(0);
  useEffect(()=>{
    if (!pendingOpen || blocked) return;
    setPendingOpen(0);
    void work("Opening…",async()=>{
      const path=await invoke<string|null>("startup_profile");
      if (path) await openFile(path);
    });
  },[pendingOpen,blocked]);
  useEffect(()=>{
    if (!file || !profile || dirty || busy || draft || daily || setup) return;
    let active = true;
    const refresh = async()=>{
      const {path}=file;
      try {
        const revision = await invoke<string>("profile_revision",{path});
        if (!active || revision===file.revision) return;
        const fresh=await invoke<{data:string;revision:string}>("read_profile",{path});
        const updated=parseProfile(fresh.data);
        if (!active || updated.handle!==profile.handle || updated.snapshots.length<=profile.snapshots.length ||
            updated.snapshots.at(-1)?.source!=="daily") return;
        replace(updated,{path,revision:fresh.revision});
      } catch { /* A missing or moved file is handled by Save as. */ }
    };
    const timer=window.setInterval(refresh,45000);
    window.addEventListener("focus",refresh);
    return ()=>{active=false;window.clearInterval(timer);window.removeEventListener("focus",refresh);};
  },[file,profile,dirty,busy,draft,daily,setup]);
  useEffect(() => {
    if (!desktop) return;
    const win = desktop;
    const unregister = [
      win.onCloseRequested(async e => {
        const c = callbacks.current;
        if (c.busy || c.dirty) {
          e.preventDefault();
          if (!c.busy && await c.discard()) await win.destroy();
        }
      }),
      win.onFocusChanged(e => setBlur(!e.payload)),
      win.onDragDropEvent(e => {
        const c = callbacks.current;
        if (e.payload.type !== "drop" || c.blocked) return;
        const paths = e.payload.paths;
        if (paths.length === 1 && paths[0].toLowerCase().endsWith(".stalkxr")) {
          void c.work("Opening…",()=>c.openFile(paths[0]));
        } else if (!c.sample) c.showDraft({tab:"export",paths});
      }),
    ];
    const requestOpen = () => setPendingOpen(n=>n+1);
    if (isMac) {
      // Subscribe before draining launch events, including Finder double-clicks.
      const pending = listen("profile-pending",requestOpen);
      unregister.push(pending,listen<FileAction>("profile-menu",e=>callbacks.current.fileAction(e.payload)));
      void pending.then(requestOpen);
    } else requestOpen();
    return () => {for (const promise of unregister) void promise.then(f=>f());};
  },[]);
  useEffect(() => {
    function key(e:KeyboardEvent) {
      if (e.key==="Escape") setMenu(false);
      // macOS shortcuts are handled by the native File menu.
      if (blocked || isMac || !e.ctrlKey) return;
      if (e.key.toLowerCase()==="s" && profile && !sample) {
        e.preventDefault(); fileAction(e.shiftKey ? "save-as" : "save-profile");
      } else if(e.key.toLowerCase()==="o") {
        e.preventDefault(); fileAction("open-profile");
      }
    }
    function outside(e:MouseEvent) {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(false);
    }
    window.addEventListener("keydown",key);
    window.addEventListener("mousedown",outside);
    return () => {
      window.removeEventListener("keydown",key);
      window.removeEventListener("mousedown",outside);
    };
  });

  return <>
    <header className={isMac ? "mac" : undefined} data-tauri-drag-region>
      <div className="logo" data-tauri-drag-region><Mark/>STALKXR</div>
      {profile && <div className="fileName" title={file?.path}>{sample ? "Example profile" : file?.path.split(/[\\/]/).pop() || "New profile"}
        {dirty && <span> · Unsaved</span>}</div>}
      <div className="spacer" data-tauri-drag-region/>
      {!sample && <button className="plain dailyButton" disabled={!!busy} onClick={()=>setDaily(true)} title="Auto-sync and unfollow alerts" aria-label="Auto-sync"><Clock3/><span>Auto-sync</span></button>}
      {!sample && <button className="plain" disabled={!!busy} onClick={()=>setSetup(true)} title={enabled?"Browser sync is on":"Set up automatic browser sync"}><ScanEye/>{enabled?"Browser on":"Browser setup"}</button>}
      {profile && <button className="plain" disabled={!!busy} onClick={async()=>{if(await discard()) replace(null);}}><FilePlus2/>New</button>}
      <button className="plain" disabled={!!busy} title={"Open a .stalkxr file ("+shortcuts.open+")"} onClick={()=>fileAction("open-profile")}>
        <FolderOpen/>{profile ? "Open" : "Open profile"}</button>
      {profile && !sample && <div className="saveGroup" ref={menuRef}>
        <button disabled={!!busy} title={"Save profile ("+shortcuts.save+")"} onClick={()=>fileAction("save-profile")}>
          {file && !dirty ? <><Check/>Saved</> : <><Save/>Save</>}</button>
        <button className="icon" aria-label="Save options" disabled={!!busy} aria-expanded={menu} onClick={()=>setMenu(!menu)}><ChevronDown/></button>
        {menu && <div className="menu"><button onClick={()=>fileAction("save-as")}>Save as…<small>{shortcuts.saveAs}</small></button></div>}
      </div>}
      {!isMac && <div className={"dots" + (blur ? " blurred" : "")}>
        <button aria-label="Minimize" onClick={()=>desktop?.minimize()}><Minus/></button>
        <button aria-label="Maximize or restore" onClick={()=>desktop?.toggleMaximize()}><Square/></button>
        <button aria-label="Close" onClick={()=>desktop?.close()}><X/></button>
      </div>}
    </header>
    {notice && <div className="banner" role="alert">{notice}<button className="icon" aria-label="Dismiss" onClick={()=>setNotice("")}><X/></button></div>}
    {!profile ? <main className="welcome">
      <div className="start">
        <h1>Follower history</h1>
        <p>See who followed and unfollowed you between Instagram syncs.</p>
        <form onSubmit={e=>{ e.preventDefault(); start(); }}>
          <label className="well handle"><AtSign/><input aria-label="Instagram username" placeholder="Instagram username" autoComplete="off"
            value={handle} onChange={e=>setHandle(e.target.value)} spellCheck={false} required/></label>
          <button disabled={!!busy} className="primary create">Create profile<ArrowRight/></button>
        </form>
        <div className="below">
          <button className="plain" disabled={!!busy} onClick={()=>start(true)}><FileUp/>Import list</button>
          <button className="plain" disabled={!!busy} onClick={()=>replace(example(),null,true)}><BookOpen/>Try example</button>
        </div>
      </div>
      <Studio/>
      <span className="privacy"><LockKeyhole/>{enabled ? "Browser sync enabled" : "No Instagram login"} · Saved locally</span>
    </main> : <main className="dashboard">
      <div className="profile flex">
        <Avatar name={profile.handle}/>
        <div className="identity"><h1>@{profile.handle}</h1>
          <div className="hint">{[profile.displayName, last ? last.followers.length.toLocaleString()+" usernames" :
            profile.countLabel ? profile.countLabel+" followers" : "", (last?.source === "capture" || last?.source === "daily") && profile.countLabel && profile.countLabel.replaceAll(",","") !== String(last.followers.length) ? "Instagram shows " + profile.countLabel : "", count ? count+" sync"+(count===1?"":"s"):""].filter(Boolean).join(" · ")}</div>
        </div>
        <div className="spacer"/>
        {sample ? <button className="primary" onClick={()=>replace(null)}>Exit example</button> : <>
          {reading && <button onClick={()=>invoke("cancel_scan")}>Cancel</button>}
          <SyncButton key={profile.handle+"-"+String(connected)} handle={profile.handle} browser={enabled} drive={connected} busy={busy}
            run={runMethod} connect={()=>work("Connecting...",()=>checkDrive(profile,true))}/>
        </>}
      </div>
      {last ? <Board key={generation+"-"+count} profile={profile}/> :
        <section className="empty">
          {busy ? <><LoaderCircle className="spin"/><h2>{busy}</h2></> : <>
            <Users/><h2>Start with your follower list</h2>
            <p>{profile.countLabel ? "Instagram shared the count but hid the usernames. " : ""}
              Your first complete list sets the baseline for future syncs.</p>
            <div className="flex">
              <button onClick={()=>showDraft({tab:"export"})}><FileUp/>Import file</button>
              <button className="primary" onClick={()=>work("Checking Drive...",()=>checkDrive(profile,!connected))}>{connected?"Check Drive":"Connect Google Drive"}</button>
            </div>
          </>}
        </section>}
    </main>}
    {report && <dialog ref={reportPanel} onCancel={()=>setReport(null)} aria-label="Google Drive report">
      <div className="flex"><h2>Google Drive</h2><div className="spacer"/><button className="icon" aria-label="Close report" onClick={()=>setReport(null)}><X/></button></div>
      <p>@{profile?.handle} / Latest available export</p>
      <Results data={report}/>
      <p className="hint">Preview only. Checking Drive reads the latest file without requesting a new export. Daily files may contain only changes, so missing names stay off your unfollow list.</p>
    </dialog>}
    {daily && <DailyDialog browser={enabled} target={profile&&last&&file&&!dirty&&!sample?{path:file.path,handle:profile.handle}:null}
      close={()=>setDaily(false)} changed={s=>setNotice(s?"Auto-sync enabled for @"+s.handle+" at "+s.time+".":"Auto-sync is off.")}/>}
    {setup && <Setup enabled={enabled} close={()=>setSetup(false)} hasProfile={!!profile} choose={async on=>{
      if (!on) {
        try {
          const settings=await invoke<{schedule:{folder?:string}|null}>("daily_settings");
          if (settings.schedule && !settings.schedule.folder) {
            if (!await ask("Turning off browser sync also stops browser auto-sync. Continue?",{title:"Stalkxr"})) return;
            await invoke("set_daily",{schedule:null});
          }
        } catch(e) {setSetup(false);setNotice(describe(e));return;}
      }
      setSetup(false); setEnabled(on); localStorage.setItem("browserSync",on?"on":"off");
      if (on && profile) void work("Connecting…",()=>scan(profile));
    }}/>}
    {draft && profile && <SyncDialog profile={profile} initial={draft} close={()=>setDraft(null)}
      commit={s=>work("Saving…",()=>record(profile,s))}/>}
  </>;
}

createRoot(document.getElementById("root")!).render(<App/>);
