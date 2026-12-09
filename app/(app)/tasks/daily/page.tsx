import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";

/** Daily logs moved out of Tasks: what the team did each day lives in the Work log. Old links land there. */
export default async function DailyLogsMoved() {
  await requireUser();
  redirect("/worklog?tab=team");
}
