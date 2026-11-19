"use server";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
import {requirePermission} from "@/lib/auth";
import {readUpdateStatus,requestUpdate} from "@/lib/updates";
export async function updateNow(){
  await requirePermission("manage_settings");
  const s=await readUpdateStatus();
  const q=new URLSearchParams({tab:"updates"});
  if(!s)q.set("error","Updater is not set up on this server.");
  else if(s.behind===0)q.set("ok","Already on the latest version.");
  else{try{await requestUpdate();q.set("ok","Update requested. The app restarts within about a minute.");}catch{q.set("error","Could not request the update.");}}
  revalidatePath("/settings");redirect(`/settings?${q}`);
}
