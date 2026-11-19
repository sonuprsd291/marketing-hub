import {readFile,writeFile,mkdir} from "node:fs/promises";
import path from "node:path";
const dir=()=>process.env.UPDATE_DIR||"/updates";
export type UpdateStatus={state:"current"|"available"|"updating"|"error";message:string;current:string;latest:string;behind:number;latestTitle:string;checkedAt:string};
/** Status is written by deploy/update.sh on the host; null when the app isn't running under the VPS updater. */
export async function readUpdateStatus():Promise<UpdateStatus|null>{
  try{const s=JSON.parse(await readFile(path.join(dir(),"status.json"),"utf8")) as UpdateStatus;return s&&typeof s.current==="string"?s:null;}catch{return null;}
}
export async function requestUpdate(){
  await mkdir(dir(),{recursive:true});await writeFile(path.join(dir(),"request"),new Date().toISOString());
}
