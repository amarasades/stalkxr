import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Bell, Clock3, X } from "lucide-react";
import { describe } from "./sync.tsx";
import { isMac } from "./platform.ts";

export type Schedule = {path:string; handle:string; time:string; notify:boolean; folder?:string|null};
type Report={created?:string;modified?:string;baseline?:number;delivery?:string;names:string[];additional:string[];batches:number};
export function Results({data}:{data:Report}){
  return <div className="driveReport">
    <strong>{data.names.length.toLocaleString()} usernames</strong>
    {data.created && <div className="deliveryDate">Export folder created {new Date(data.created).toLocaleString()}</div>}
    {data.modified && data.created && Date.parse(data.modified)>Date.parse(data.created) &&
      <div>File updated {new Date(data.modified).toLocaleString()}</div>}
    {!data.delivery && <div>Across {data.batches} {data.batches===1?"export":"exports"}</div>}
    {data.baseline!==undefined && <div className="coverage">{data.names.length-data.additional.length} of {data.baseline} names from your last saved list appear here.</div>}
    {data.additional.length===0 ? <div>No new usernames in this export.</div> : <details open><summary>{data.additional.length} names outside your last saved list</summary>
      <div>{data.additional.map(n=>"@"+n).join("  ")}</div></details>}
    <details><summary>View all usernames</summary>
      <div>{data.names.map(n=>"@"+n).join("  ")}</div></details>
  </div>
}
const cloud="google://exports";
export async function connectDrive(force=false){
  if(!force && await invoke<boolean>("google_connected"))return;
  const configured=await invoke<boolean>("google_configured");
  let path:string|null=null;
  if(!configured){
    path=await open({title:"Publisher setup - select Google Desktop OAuth JSON",filters:[{name:"Desktop OAuth",extensions:["json"]}]});
    if(!path)throw new Error("Google connection canceled.");
  }
  await invoke("connect_google",{path});
}
export type DriveReport=Report;
type Settings = {schedule: Schedule|null; status: {at:number; ok:boolean; message:string;report?:Report}|null};

export function DailyDialog({browser,target, close, changed}: {
  browser:boolean;
  target: {path:string;handle:string}|null;
  close:()=>void;
  changed:(schedule:Schedule|null)=>void;
}) {
  const panel=useRef<HTMLDialogElement>(null);
  const [settings,setSettings]=useState<Settings>();
  const [time,setTime]=useState("12:00");
  const [notify,setNotify]=useState(true);
  const [error,setError]=useState("");
  const [pending,setPending]=useState(false);
  const [drive,setDrive]=useState(true);
  const [folder,setFolder]=useState("");
  const [preview,setPreview]=useState<Report>();
  const [connected,setConnected]=useState(false);
  const [configured,setConfigured]=useState(false);
  const current=settings?.schedule;
  const same=current && current.path===target?.path && current.handle===target.handle;
  const status=settings?.status;
  useEffect(()=>{
    panel.current?.showModal();
    invoke<boolean>("google_connected").then(setConnected);
    invoke<boolean>("google_configured").then(setConfigured);
    invoke<Settings>("daily_settings").then(s=>{
      setSettings(s);
      if(s.schedule){
        const job=s.schedule;
        const sameProfile=job.path===target?.path && job.handle===target.handle;
        setDrive(!!job.folder);
        // A local export folder has no account identifier. Never carry it to another profile.
        if(sameProfile || job.folder===cloud) setFolder(job.folder||"");
        setTime(job.time);
        setNotify(job.notify);
      }
    }).catch(e=>setError(describe(e)));
  },[]);
  async function inspect(pick:boolean,online=false){
    setPending(true);setError("");setPreview(undefined);
    try {
      if(online){await connectDrive();setConnected(true);}
      const dir=online?cloud:pick?await open({directory:true,multiple:false,title:"Select this account’s synced export folder"}):folder;
      if(!dir||!target)return;
      // Only a successful preview can select a new source. A failed preview
      // must not enable Save or replace the existing system schedule.
      setFolder("");
      const report=await invoke<Report>("preview_drive",{folder:dir,path:target.path});
      setFolder(dir);
      setPreview(report);
    }catch(e){setError(describe(e));}
    finally{setPending(false);}
  }
  async function apply(schedule:Schedule|null) {
    setPending(true);
    try {
      await invoke("set_daily",{schedule});
      changed(schedule);
      close();
    } catch(e) {setError(describe(e));}
    finally {setPending(false);}
  }
  return <dialog className="daily" ref={panel} onCancel={e=>pending?e.preventDefault():close()} aria-label="Auto-sync">
    <div className="flex"><Clock3/><h2>Auto-sync</h2><div className="spacer"/>
      <button className="icon" disabled={pending} onClick={close} aria-label="Close auto-sync"><X/></button>
    </div>
    {settings ? <>
      {current ? <>
        <p><strong>On · {current.folder?"Google Drive":"Browser"} · @{current.handle} at {current.time}</strong><br/>
          <span className="filePath">{current.path}</span></p>
        {status && <p className={status.ok?"hint":"warning"}>Last run · {new Date(status.at).toLocaleString()}<br/>{status.message}</p>}
        {status?.report && !preview && <Results data={status.report}/>}
      </> : <p>Off · Stalkxr can check one saved profile each day, even when the app is closed.</p>}
      {target ? <>
        {current && !same && <p className="warning">Scheduling @{target.handle} replaces the schedule above.
          {drive && current.folder && current.folder!==cloud && !folder && " Choose this profile’s export folder or check Drive first."}</p>}
        <div className="flex">
          <button disabled={pending} className={drive?"primary":""} onClick={()=>{setDrive(true);setError("")}}>Google Drive</button>
          <button disabled={!browser||pending} className={!drive?"primary":""} onClick={()=>{setDrive(false);setError("");setPreview(undefined)}}>Browser</button>
        </div>
        {drive && <>
          <p className="hint">Instagram sends your daily export to Drive. Stalkxr looks for @{target.handle} and reads follower JSON files only. Google requests read access to all Drive files.</p>
          <div className="flex">
            <button className="primary" disabled={pending} onClick={()=>inspect(false,true)}>{pending?"Working...":connected?"Check Drive":configured?"Connect Google Drive":"Set up Google client"}</button>
            {connected && <button disabled={pending||current?.folder===cloud} onClick={async()=>{
              try{await invoke("forget_google");setConnected(false);setPreview(undefined);setFolder("");}catch(e){setError(describe(e));}
            }}>Disconnect</button>}
          </div>
          <details><summary>Setup and local folder options</summary>
            <p className="hint">In Accounts Center choose Google Drive, Daily, Followers and following, All time and JSON. Turn off a cloud schedule before disconnecting.</p>
            <button disabled={pending} onClick={()=>inspect(true)}>Use local folder</button>
            {folder && folder!==cloud && <button disabled={pending} onClick={()=>inspect(false)}>Preview</button>}
          </details>
          {folder && <p className="filePath">{folder===cloud?"Direct Google Drive connection":folder}</p>}
          {preview && <Results data={preview}/>}
          <p className="hint">Daily exports can be partial. Drive checks leave your timeline unchanged and never send unfollow alerts.</p>
        </>}
        <label className="setting">Local time for @{target.handle}
          <input type="time" required value={time} onChange={e=>setTime(e.target.value)}/>
        </label>
        {!drive && <><label className="setting"><span className="flex"><Bell/>Notify me about unfollows</span>
          <input type="checkbox" checked={notify} onChange={e=>setNotify(e.target.checked)}/>
        </label>
        <p className="hint">Notifications include usernames. A rename or deactivation can also look like an unfollow.</p>
        <p className="hint">Stay signed in and online. A browser tab may briefly appear. Keep the app and profile files in place.</p></>}
        {isMac && <p className="hint">Keep Stalkxr in Applications and allow it to run in the background. A sleeping Mac can catch up on wake. If it’s shut down, the next check is tomorrow.</p>}
      </> : <p>Open a saved profile with a baseline to schedule it.</p>}
      <div className="actions">
        {current && <button disabled={pending} onClick={()=>apply(null)}>Turn off</button>}
        {target && <button className="primary" disabled={pending||!time||(drive?(!folder||(folder===cloud&&!connected)):!browser)} onClick={()=>apply({...target,time,notify:!drive&&notify,folder:drive?folder:null})}>
          {pending?"Saving…":same?"Save changes":current?"Replace schedule":"Enable auto-sync"}
        </button>}
      </div>
    </> : !error && <p>Checking schedule…</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </dialog>;
}
