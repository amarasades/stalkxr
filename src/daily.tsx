import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Bell, Clock3, X } from "lucide-react";
import { describe } from "./sync.tsx";

export type Schedule = {path:string; handle:string; time:string; notify:boolean};
type Settings = {schedule: Schedule|null; status: {at:number; ok:boolean; message:string}|null};

export function DailyDialog({target, close, changed}: {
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
  const current=settings?.schedule;
  const same=current && current.path===target?.path && current.handle===target.handle;
  const status=settings?.status;
  useEffect(()=>{
    panel.current?.showModal();
    invoke<Settings>("daily_settings").then(s=>{
      setSettings(s);
      if(s.schedule){setTime(s.schedule.time);setNotify(s.schedule.notify);}
    }).catch(e=>setError(describe(e)));
  },[]);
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
        <p><strong>On · @{current.handle} at {current.time}</strong><br/>
          <span className="filePath">{current.path}</span></p>
        {status && <p className={status.ok?"hint":"warning"}>Last run · {new Date(status.at).toLocaleString()}<br/>{status.message}</p>}
      </> : <p>Off · Stalkxr can check one saved profile each day, even when the app is closed.</p>}
      {target ? <>
        {current && !same && <p className="warning">Scheduling @{target.handle} replaces the schedule above.</p>}
        <label className="setting">Local time for @{target.handle}
          <input type="time" required value={time} onChange={e=>setTime(e.target.value)}/>
        </label>
        <label className="setting"><span className="flex"><Bell/>Notify me about unfollows</span>
          <input type="checkbox" checked={notify} onChange={e=>setNotify(e.target.checked)}/>
        </label>
        <p className="hint">Windows notifications include usernames. A rename or deactivation can also look like an unfollow.</p>
        <p className="hint">Windows must be signed in and online. A browser tab may briefly appear. Keep the app and profile files in place. Missed runs can catch up later.</p>
      </> : <p>Open a saved profile with a baseline and enable browser sync to schedule it.</p>}
      <div className="actions">
        {current && <button disabled={pending} onClick={()=>apply(null)}>Turn off</button>}
        {target && <button className="primary" disabled={pending||!time} onClick={()=>apply({...target,time,notify})}>
          {pending?"Saving…":same?"Save changes":current?"Replace schedule":"Enable daily sync"}
        </button>}
      </div>
    </> : !error && <p>Checking Windows schedule…</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </dialog>;
}
