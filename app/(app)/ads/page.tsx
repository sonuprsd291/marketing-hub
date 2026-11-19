import { PaidOverview } from "@/components/paid-overview";
import type {SP} from "@/lib/queries";
export default async function AdsPage({searchParams}:{searchParams:SP}) {return <PaidOverview searchParams={searchParams}/>;}
