import {services} from './services.js';
import config from '../firebase-applet-config.json' with {type:'json'};

type Mutation={namespace:string;id:string;data?:any;merge?:boolean;deleted?:boolean};
type ReadDocument=(namespace:string,id:string)=>Promise<any>;
const mirrored=new Set(['authAccounts','authSessions','mfaSessions','users']);
export function firestoreValue(value:any):any{
 if(value===null)return {nullValue:null};
 if(typeof value==='string')return {stringValue:value};
 if(typeof value==='boolean')return {booleanValue:value};
 if(typeof value==='number'&&Number.isFinite(value))return Number.isSafeInteger(value)?{integerValue:String(value)}:{doubleValue:value};
 if(Array.isArray(value))return {arrayValue:{values:value.map(firestoreValue)}};
 if(value&&typeof value==='object')return {mapValue:{fields:Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).map(([key,v])=>[key,firestoreValue(v)]))}};
 throw Error('Unsupported mirror value');
}
/** Optional compatibility copies for existing Firestore rules. SQL remains the
 * authority. Quota errors must never delay or undo a successful SQL login. */
export async function mirrorAuthChanges(changes:Mutation[],read:ReadDocument,deps:{request?:typeof fetch;token?:()=>Promise<string>;budgetMs?:number}={}){
 const relevant=changes.filter(c=>mirrored.has(c.namespace));if(!relevant.length)return false;
 const controller=new AbortController();let timer:ReturnType<typeof setTimeout>;
 const work=async()=>{
  const writes:any[]=[];
  const name=(ns:string,id:string)=>`projects/${config.projectId}/databases/${config.firestoreDatabaseId}/documents/${ns}/${id}`;
  for(const change of relevant){
   if(change.namespace==='authSessions'){
    const session=await read(change.namespace,change.id);controller.signal.throwIfAborted();
    if(!session){writes.push({delete:name(change.namespace,change.id)});continue;}
    // Direct Firestore access cannot outlive the five-minute idle window even
    // when a later compatibility write fails. Activity alone refreshes it.
    const data={...session,expiresAt:Math.min(session.expiresAt,(session.lastActivityAt||session.issuedAt)+300000)};
    writes.push({update:{name:name(change.namespace,change.id),fields:firestoreValue(data).mapValue.fields}});
    const proof=await read('mfaSessions',change.id);controller.signal.throwIfAborted();
    if(proof && proof.authTime===session.authTime)writes.push({update:{name:name('mfaSessions',change.id),fields:firestoreValue(proof).mapValue.fields}});
    const account=await read('authAccounts',session.uid);controller.signal.throwIfAborted();
    if(account)writes.push({update:{name:name('authAccounts',session.uid),fields:firestoreValue(account).mapValue.fields}});
   }else if(change.deleted)writes.push({delete:name(change.namespace,change.id)});
   else writes.push({update:{name:name(change.namespace,change.id),fields:firestoreValue(change.data).mapValue.fields},...(change.merge?{updateMask:{fieldPaths:Object.keys(change.data)}}:{})});
  }
  if(!writes.length)return false;
  const token=await (deps.token?deps.token():services().auth.app.options.credential!.getAccessToken().then(t=>t.access_token));controller.signal.throwIfAborted();
  const response=await (deps.request||fetch)(`https://firestore.googleapis.com/v1/projects/${config.projectId}/databases/${config.firestoreDatabaseId}/documents:commit`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({writes}),signal:controller.signal,redirect:'error'});
  await response.body?.cancel();return response.ok;
 };
 try{return await Promise.race([work(),new Promise<false>(resolve=>{timer=setTimeout(()=>{controller.abort();resolve(false);},deps.budgetMs||1500);})]);}
 catch{return false;}
 finally{clearTimeout(timer!);}
}
