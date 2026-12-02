import {mirrorAuthChanges} from './authMirror.js';
import { Pool, neonConfig } from '@neondatabase/serverless';
import WebSocket from 'ws';
import { randomUUID } from 'node:crypto';
import { services } from './services.js';

// These records have one authority once Postgres is configured. Never fall back
// to Firestore after a Postgres failure (that would resurrect revoked sessions).
const namespaces = new Set(['authAccounts','authSessions','mfaChallenges','mfaSessions','passwordResets','authRateLimits','users','authLearningStage','whatsappLinks','whatsappCodes','whatsappEvents']);
const imported = new Set(['authAccounts','users']);
const snapshot = (ref:any, data:any) => ({id:ref.id,ref,exists:data!==undefined,data:()=>data===undefined?undefined:structuredClone(data)});
export const postgresAuthConfigured = () => Boolean(process.env.AUTH_DATABASE_URL);
export async function bounded<T>(promise:Promise<T>, ms=3500):Promise<T>{
 let timer:ReturnType<typeof setTimeout>;
 try{return await Promise.race([promise,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(new Error('Authentication source unavailable'),{code:'AUTH_SOURCE_UNAVAILABLE'})),ms);})]);}
 finally{clearTimeout(timer!);}
}
export const AUTH_SCHEMA = `CREATE TABLE IF NOT EXISTS academia_auth_documents (
 namespace text NOT NULL, id text NOT NULL, data jsonb, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(namespace,id)
)`;

type SqlClient={query:(text:string,values?:any[])=>Promise<{rows:any[]}>;release?:()=>void};
type SqlPool=SqlClient & {connect:()=>Promise<SqlClient>};
export class PostgresAuthStore {
 private ready:Promise<any>|undefined;
 private lastCleanup=0;
 constructor(private pool:SqlPool,private source:()=>any,private mirror?:typeof mirrorAuthChanges){}
 async initialize(){
  if(!this.ready)this.ready=this.pool.query(AUTH_SCHEMA).catch(error=>{this.ready=undefined;throw error;});
  await this.ready;
 }
 collection(name:string):any{
  if(!namespaces.has(name))return this.source().collection(name);
  return {doc:(id=randomUUID())=>{
   if(typeof id!=='string'||!id||id.length>256||id.includes('/'))throw Error('Invalid authentication document');
   const ref:any={id,namespace:name,get:()=>this.read(this.pool,ref),set:(data:any,options?:any)=>this.runTransaction(async(tx:any)=>{if(options?.merge)await tx.get(ref);tx.set(ref,data,options);}),update:(data:any)=>this.runTransaction(async(tx:any)=>{await tx.get(ref);tx.update(ref,data);}),delete:()=>this.runTransaction(async(tx:any)=>{tx.delete(ref);})};return ref;
  }};
 }
 private async read(client:SqlClient,ref:any){
  await this.initialize();
  let row=(await client.query('SELECT data FROM academia_auth_documents WHERE namespace=$1 AND id=$2',[ref.namespace,ref.id])).rows[0];
  if(!row && imported.has(ref.namespace)){
   // A missing security snapshot is not permission to skip MFA. Seed only from
   // the trusted server-side Firestore source, or reject the login.
   const original=await bounded<any>(this.source().collection(ref.namespace).doc(ref.id).get());
   await client.query('INSERT INTO academia_auth_documents(namespace,id,data) VALUES($1,$2,$3::jsonb) ON CONFLICT DO NOTHING',[ref.namespace,ref.id,original.exists?JSON.stringify(original.data()):null]);
   row=(await client.query('SELECT data FROM academia_auth_documents WHERE namespace=$1 AND id=$2',[ref.namespace,ref.id])).rows[0];
  }
  return snapshot(ref,row?.data??undefined);
 }
 async runTransaction<T>(fn:(tx:any)=>Promise<T>):Promise<T>{
  await this.initialize();
  for(let attempt=0;attempt<4;attempt++){
   const client=await this.pool.connect();
   try{
    await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
    await client.query("SET LOCAL statement_timeout = '8s'");
    await client.query("SET LOCAL lock_timeout = '3s'");
    const writes:any[]=[];
    const check=(ref:any)=>{if(!ref?.namespace||!namespaces.has(ref.namespace))throw Error('Cross-store transaction refused');};
    const tx={get:async(ref:any)=>{check(ref);return this.read(client,ref);},set:(ref:any,data:any,options?:any)=>{check(ref);writes.push({ref,data,merge:!!options?.merge});},update:(ref:any,data:any)=>{check(ref);writes.push({ref,data,merge:true,existing:true});},delete:(ref:any)=>{check(ref);writes.push({ref,deleted:true});}};
    const result=await fn(tx);
    for(const write of writes){
     const {ref}=write;
     if(write.deleted){await client.query('INSERT INTO academia_auth_documents(namespace,id,data) VALUES($1,$2,NULL) ON CONFLICT(namespace,id) DO UPDATE SET data=NULL,updated_at=now()',[ref.namespace,ref.id]);continue;}
     if(write.existing){const old=(await client.query('SELECT data FROM academia_auth_documents WHERE namespace=$1 AND id=$2',[ref.namespace,ref.id])).rows[0];if(!old?.data)throw Error('Authentication document missing');}
     const merge=write.merge?'COALESCE(academia_auth_documents.data,\'{}\'::jsonb) || EXCLUDED.data':'EXCLUDED.data';
     await client.query(`INSERT INTO academia_auth_documents(namespace,id,data) VALUES($1,$2,$3::jsonb) ON CONFLICT(namespace,id) DO UPDATE SET data=${merge},updated_at=now()`,[ref.namespace,ref.id,JSON.stringify(write.data)]);
    }
    await client.query('COMMIT');
    if(this.mirror)await this.mirror(writes.map(w=>({namespace:w.ref.namespace,id:w.ref.id,data:w.data,merge:w.merge,deleted:w.deleted})),async(namespace,id)=>(await client.query('SELECT data FROM academia_auth_documents WHERE namespace=$1 AND id=$2',[namespace,id])).rows[0]?.data).catch(()=>false);
    return result;
   }catch(error:any){await client.query('ROLLBACK').catch(()=>{});if(['40001','40P01'].includes(error.code)&&attempt<3)continue;throw error;}
   finally{client.release?.();}
  }
  throw Error('Authentication transaction unavailable');
 }
 async primeExistingProfiles(){
  await this.initialize();
  const saved=(await this.pool.query("SELECT data FROM academia_auth_documents WHERE namespace='authMigration' AND id='initial-v1'")).rows[0]?.data;
  if(saved)return saved.profiles as number;
  const source=this.source();
  const profiles=await bounded<any>(source.collection('users').limit(501).get());
  if(profiles.docs.length>500)throw Error('Recovery migration requires pagination');
  const accounts=profiles.docs.length?await bounded<any>(source.getAll(...profiles.docs.map((doc:any)=>source.collection('authAccounts').doc(doc.id)))):[];
  const rows:any[]=[];
  profiles.docs.forEach((doc:any,index:number)=>{rows.push({namespace:'users',id:doc.id,data:doc.data()},{namespace:'authAccounts',id:doc.id,data:accounts[index].exists?accounts[index].data():null});});
  rows.push({namespace:'authMigration',id:'initial-v1',data:{profiles:profiles.docs.length,createdAt:Date.now()}});
  const payload=JSON.stringify(rows);
  if(Buffer.byteLength(payload)>8*1024*1024)throw Error('Recovery migration requires smaller batches');
  // One atomic insert; never overwrite newer credentials, MFA settings or account renewals.
  await this.pool.query('INSERT INTO academia_auth_documents(namespace,id,data) SELECT namespace,id,data FROM jsonb_to_recordset($1::jsonb) AS seed(namespace text,id text,data jsonb) ON CONFLICT DO NOTHING',[payload]);
  return profiles.docs.length as number;
 }
 async health(){
  await this.initialize();await this.pool.query('SELECT 1');
  if(Date.now()-this.lastCleanup>600000){
   await this.pool.query("DELETE FROM academia_auth_documents WHERE (namespace,id) IN (SELECT namespace,id FROM academia_auth_documents WHERE namespace IN ('authSessions','mfaChallenges','mfaSessions','passwordResets','authRateLimits') AND updated_at < now()-interval '24 hours' LIMIT 500)");
   this.lastCleanup=Date.now();
  }
  return true;
 }
}
let store:PostgresAuthStore|undefined;
export function authenticationDb():ReturnType<typeof services>['db']{
 if(!postgresAuthConfigured())return services().db;
 if(!store){
  neonConfig.webSocketConstructor=WebSocket;
  const pool=new Pool({connectionString:process.env.AUTH_DATABASE_URL,max:3,connectionTimeoutMillis:8000,idleTimeoutMillis:1000,query_timeout:10000});
  pool.on('error',()=>console.error('[Authentication database] connection unavailable'));
  store=new PostgresAuthStore(pool as any,()=>services().db,mirrorAuthChanges);
 }
 return store as unknown as ReturnType<typeof services>['db'];
}
export function authenticationServices(){return {...services(),db:authenticationDb()};}

export async function authStorageHealth(){if(!postgresAuthConfigured())return {ready:false,provider:'firestore'};authenticationDb();await store!.health();try{const profiles=await store!.primeExistingProfiles();return {ready:true,provider:'postgres',recoveryReady:true,recoveryProfiles:profiles};}catch{console.warn('[Authentication database] initial recovery snapshot pending');return {ready:true,provider:'postgres',recoveryReady:false};}}
