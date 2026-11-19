import {requireUser} from "@/lib/auth";
import {ROLE_LABEL} from "@/lib/permissions";
import Link from "@/components/client-link";
import {PageHeader,Card,Empty} from "@/components/ui";
export default async function Forbidden(){const user=await requireUser();return <><PageHeader title="Access restricted" description={`Your ${ROLE_LABEL[user.role]} role does not allow this action.`}/><Card><Empty title="This action needs a different role"><p>Ask an Admin or the Owner to review your access.</p><Link href="/dashboard" className="btn mt-4">Back to dashboard</Link></Empty></Card></>;}
