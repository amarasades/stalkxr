import {useEffect,useRef,useState} from "react";
import {Check,ChevronDown,Cloud,FileUp,Info,LoaderCircle,RefreshCw,ScanEye} from "lucide-react";
import {methods,preferred,type Method} from "./methods.ts";

const icons={browser:ScanEye,drive:Cloud,file:FileUp};
export function SyncButton({handle,browser,drive,busy,run,connect}:{
  handle:string;browser:boolean;drive:boolean;busy:string;
  run:(method:Method)=>void;connect:()=>void;
}){
  const key="syncMethod."+handle;
  const [saved,setSaved]=useState(()=>localStorage.getItem(key));
  const [open,setOpen]=useState(false);
  const [help,setHelp]=useState<Method|null>(null);
  const root=useRef<HTMLDivElement>(null);
  const toggle=useRef<HTMLButtonElement>(null);
  const selected=preferred(saved,browser,drive);
  const unavailable=selected==="drive"&&!drive;
  useEffect(()=>{
    if(!open)return;
    const outside=(e:Event)=>{if(!root.current?.contains(e.target as Node))setOpen(false)};
    const escape=(e:KeyboardEvent)=>{if(e.key==="Escape"){setOpen(false);toggle.current?.focus()}};
    document.addEventListener("pointerdown",outside);
    document.addEventListener("focusin",outside);
    document.addEventListener("keydown",escape);
    return ()=>{
      document.removeEventListener("pointerdown",outside);
      document.removeEventListener("focusin",outside);
      document.removeEventListener("keydown",escape);
    };
  },[open]);
  function choose(m:Method){
    setOpen(false);
    setSaved(m);
    localStorage.setItem(key,m);
    run(m);
  }
  return <div ref={root} className="syncSplit">
    <small className="currentMethod">{unavailable?"Drive disconnected":methods[selected].name}</small>
    <button className="primary" disabled={!!busy||unavailable}
      title={unavailable?"Connect Google Drive in Sync options":methods[selected].name}
      onClick={()=>choose(selected)}>
      {busy?<LoaderCircle className="spin"/>:<RefreshCw/>}{busy||"Sync now"}
    </button>
    <button ref={toggle} className="primary" aria-label="Sync options" aria-expanded={open}
      disabled={!!busy} onClick={()=>{setHelp(null);setOpen(!open)}}><ChevronDown/></button>
    {open&&!busy&&<div className="methodPanel" role="group" aria-label="Sync methods">
      <small>Choose a method to sync now</small>
      {(Object.keys(methods) as Method[]).map(m=>{
        const item=methods[m], Icon=icons[m], off=m==="drive"&&!drive;
        return <div key={m}>
          <div className="methodRow">
            <button disabled={off} aria-pressed={selected===m} onClick={()=>choose(m)}>
              <Icon/><span>{item.name}<small>{off?"Not connected":m==="browser"&&!browser?"Set up browser sync":item.summary}</small></span>
              {selected===m&&<Check/>}
            </button>
            <button className="icon" title={"About "+item.name} aria-label={"About "+item.name}
              aria-expanded={help===m} onClick={()=>setHelp(help===m?null:m)}><Info/></button>
          </div>
          {help===m&&<p className="methodHelp">{item.info}</p>}
          {off&&<button className="small plain connectLink" onClick={()=>{setOpen(false);connect()}}>Connect Google Drive</button>}
        </div>
      })}
    </div>}
  </div>;
}
