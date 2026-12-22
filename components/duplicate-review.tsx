import { OutArrow } from "./move-arrow";
import {DUPLICATE_POLICY_VERSION} from '@/lib/content-overlap';
import {ShieldCheck,TriangleAlert} from 'lucide-react';
import type {DuplicateReview} from '@/lib/editorial-duplicates';
import {recheckEditorialTopic,existingArticleRefresh} from '@/app/(app)/seo/article-actions/actions';
import {SubmitButton} from './client-widgets';
export function DuplicateCheck({review,clientId,id,week,canRecheck=true,compact=false,view='topics'}:{compact?:boolean;view?:string;canRecheck?:boolean;review?:DuplicateReview;clientId:string;id:string;week:string}){
 review=review?.policyVersion===DUPLICATE_POLICY_VERSION?review:undefined;
 const blocked=review?.matches.some(m=>m.level==='duplicate');
 const ready=!blocked;
 if(compact&&!review?.matches.length)return null;
 const fields=<><input type="hidden" name="clientId" value={clientId}/><input type="hidden" name="id" value={id}/><input type="hidden" name="week" value={week}/><input type="hidden" name="view" value={view}/></>;
 const label=blocked?'Matching title or copied text':review?.matches.length?'Related articles (optional)':'Published articles checked';
 const body=<><p>{review?`${review.count} published articles checked · ${new Date(review.checkedAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})} IST`:'Check published website articles before drafting or scheduling.'}</p>{review?.notice&&<p>{review.notice}</p>}{ready&&<p>Related content is a reference, not a restriction. You can write a new article with a different audience, question or angle.</p>}{review?.matches.map(m=><div className="duplicate-match" key={m.url}><a href={m.url} className="link" target="_blank" rel="noreferrer">{m.title} <OutArrow /></a><p>{m.reason}</p><form action={existingArticleRefresh}>{fields}<input type="hidden" name="existingUrl" value={m.url}/><SubmitButton className="btn btn-sm">Refresh instead (optional)</SubmitButton></form></div>)}{canRecheck&&<form action={recheckEditorialTopic}>{fields}<SubmitButton className="btn btn-sm" pendingText="Checking website…">{review?'Recheck':'Check website articles'}</SubmitButton></form>}</>;
 return compact?<details className={`duplicate-review studio-duplicate ${blocked?'needs-check':'is-reference'}`}><summary>{ready?<ShieldCheck size={15}/>:<TriangleAlert size={15}/>}<strong>{label}</strong><span>Details</span></summary>{body}</details>:<section className={`duplicate-review ${blocked?'needs-check':'is-reference'}`}><strong>{label}</strong>{body}</section>;
}
