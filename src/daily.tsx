import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Bell, Clock3, X } from "lucide-react";
import { describe } from "./sync.tsx";

export type Schedule = {path:string; handle:string; time:string; notify:boolean; folder?:string|null};
type Report={names:string[];additional:string[];batches:number};
function Results({data}:{data:Report}){
  return <div className="driveReport">
    <strong>{data.names.length} usernames · {data.batches} exports</strong>
    <details open><summary>{data.additional.length} outside the last complete list</summary>
      <div>{data.additional.map(n=>"@"+n).join("  ")}</div></details>
    <details><summary>All usernames seen in this folder</summary>
      <div>{data.names.map(n=>"@"+n).join("  ")}</div></details>
  </div>
}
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
  const [drive,setDrive]=useState(!browser);
  const [folder,setFolder]=useState("");
  const [preview,setPreview]=useState<Report>();
  const current=settings?.schedule;
  const same=current && current.path===target?.path && current.handle===target.handle;
  const status=settings?.status;
  useEffect(()=>{
    panel.current?.showModal();
    invoke<Settings>("daily_settings").then(s=>{
      setSettings(s);
      if(s.schedule){setDrive(!!s.schedule.folder);setFolder(s.schedule.folder||"");setTime(s.schedule.time);setNotify(s.schedule.notify);}
    }).catch(e=>setError(describe(e)));
  },[]);
  async function inspect(pick:boolean){
    setPending(true);setError("");setPreview(undefined);
    try {
      const dir=pick?await open({directory:true,multiple:false,title:"Select this account’s synced export folder"}):folder;
      if(!dir||!target)return;
      setFolder(dir);
      setPreview(await invoke<Report>("preview_drive",{folder:dir,path:target.path}));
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
  return <dialog className="daily" ref={panel} onCancel={e=>pending?e.preventDefault():close()} aria-label="Daily sync">
    <div className="flex"><Clock3/><h2>Daily sync</h2><div className="spacer"/>
      <button className="icon" disabled={pending} onClick={close} aria-label="Close daily sync"><X/></button>
    </div>
    {settings ? <>
      {current ? <>
        <p><strong>On · {current.folder?"Google Drive":"Browser"} · @{current.handle} at {current.time}</strong><br/>
          <span className="filePath">{current.path}</span></p>
        {status && <p className={status.ok?"hint":"warning"}>Last run · {new Date(status.at).toLocaleString()}<br/>{status.message}</p>}
        {status?.report && !preview && <Results data={status.report}/>}
      </> : <p>Off · Stalkxr can check one saved profile each day, even when the app is closed.</p>}
      {target ? <>
        {current && !same && <p className="warning">Scheduling @{target.handle} replaces the schedule above.</p>}
        <div className="flex">
          <button disabled={pending} className={drive?"primary":""} onClick={()=>{setDrive(true);setError("")}}>Google Drive</button>
          <button disabled={!browser||pending} className={!drive?"primary":""} onClick={()=>{setDrive(false);setError("");setPreview(undefined)}}>Browser</button>
        </div>
        {drive && <>
          <p className="hint">Use a synced folder only for @{target.handle}. Choose Followers and following, All time and JSON in Accounts Center.</p>
          <div className="flex"><button disabled={pending} onClick={()=>inspect(true)}>Choose folder</button>
            {folder && <button disabled={pending} onClick={()=>inspect(false)}>Preview</button>}</div>
          {folder && <p className="filePath">{folder}</p>}
          {preview && <Results data={preview}/>}
          <p className="hint">Daily files may contain only changes. This report lists usernames seen across the folder. It never replaces your timeline or sends unfollow alerts.</p>
        </>}
        <label className="setting">Local time for @{target.handle}
          <input type="time" required value={time} onChange={e=>setTime(e.target.value)}/>
        </label>
        {!drive && <><label className="setting"><span className="flex"><Bell/>Notify me about unfollows</span>
          <input type="checkbox" checked={notify} onChange={e=>setNotify(e.target.checked)}/>
        </label>
        <p className="hint">Windows notifications include usernames. A rename or deactivation can also look like an unfollow.</p>
        <p className="hint">Windows must be signed in and online. A browser tab may briefly appear. Keep the app and profile files in place. Missed runs can catch up later.</p></>}
      </> : <p>Open a saved profile with a baseline to schedule it.</p>}
      <div className="actions">
        {current && <button disabled={pending} onClick={()=>apply(null)}>Turn off</button>}
        {target && <button className="primary" disabled={pending||!time||(drive?!folder:!browser)} onClick={()=>apply({...target,time,notify:!drive&&notify,folder:drive?folder:null})}>
          {pending?"Saving…":same?"Save changes":current?"Replace schedule":"Enable daily sync"}
        </button>}
      </div>
    </> : !error && <p>Checking Windows schedule…</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </dialog>;
}
