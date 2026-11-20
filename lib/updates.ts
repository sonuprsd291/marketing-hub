import {readFile,writeFile,mkdir} from "node:fs/promises";
import path from "node:path";
import { deriveProgress, type RawStatus, type UpdateProgress } from "./update-progress";
const dir=()=>process.env.UPDATE_DIR||"/updates";
export type UpdateStatus=RawStatus;
/** Status is written by deploy/update.sh on the host; null when the app isn't running under the VPS updater. */
export async function readUpdateStatus():Promise<UpdateStatus|null>{
  try{const s=JSON.parse(await readFile(path.join(dir(),"status.json"),"utf8")) as UpdateStatus;return s&&typeof s.current==="string"?s:null;}catch{return null;}
}
export async function requestUpdate(){
  await mkdir(dir(),{recursive:true});await writeFile(path.join(dir(),"request"),new Date().toISOString());
}

async function readRequestAt():Promise<string|null>{
  try{const t=(await readFile(path.join(dir(),"request"),"utf8")).trim();return Number.isFinite(Date.parse(t))?t:new Date().toISOString();}catch{return null;}
}
/** Status plus the extra stage / elapsed-time details shown on the Updates card. */
export async function readUpdateProgress():Promise<UpdateProgress|null>{
  const s=await readUpdateStatus();if(!s)return null;
  return deriveProgress(s,await readRequestAt());
}
