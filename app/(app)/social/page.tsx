import { SocialOverview } from "@/components/social-overview";
import { redirect } from "next/navigation";
import { one, type SP } from "@/lib/queries";
export default async function SocialPage({searchParams}:{searchParams:SP}) {
  const sp=await searchParams;
  if(one(sp.edit))redirect(`/social/create?${new URLSearchParams(Object.entries(sp).flatMap(([k,v])=>v===undefined?[]:[[k,one(v)!]]))}`);
  return <SocialOverview searchParams={Promise.resolve(sp)}/>;
}
