import {PGlite} from '@electric-sql/pglite';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PostgresAuthStore} from '../backend/authStore';

test('Postgres commits auth state independently, rolls back and consumes OTP atomically',async()=>{
 const sql=new PGlite();
 let offline=false,sourceReads=0;
 const source={collection:(name:string)=>({doc:(id:string)=>({get:async()=>{sourceReads++;if(offline)throw Error('Firestore quota exhausted');return {exists:true,data:()=>name==='users'?{id,twoFactorEnabled:true,role:'particulier'}:{version:2,passwordHash:'preserved',registeredAt:123}};}})})};
 const client={query:(q:string,v?:any[])=>sql.query(q,v),release:()=>{}};
 const pool={...client,connect:async()=>client};const db=new PostgresAuthStore(pool as any,()=>source);
 try{
  const account=db.collection('authAccounts').doc('alice');assert.equal((await account.get()).data().version,2);
  const profile=db.collection('users').doc('alice');assert.equal((await profile.get()).data().twoFactorEnabled,true);
  offline=true;const before=sourceReads;assert.equal((await account.get()).data().passwordHash,'preserved');assert.equal(sourceReads,before);
  const session=db.collection('authSessions').doc('one'),otp=db.collection('mfaChallenges').doc('one');
  await session.set({uid:'alice',lastActivityAt:100,expiresAt:999});await otp.set({hash:'verified-server-side',attempts:0});
  await assert.rejects(db.runTransaction(async(tx:any)=>{tx.update(session,{lastActivityAt:200});throw Error('rollback');}),/rollback/);assert.equal((await session.get()).data().lastActivityAt,100);
  const consume=()=>db.runTransaction(async(tx:any)=>{const challenge=await tx.get(otp);if(!challenge.exists)return false;tx.set(db.collection('mfaSessions').doc('one'),{authTime:100});tx.delete(otp);return true;});
  assert.equal(await consume(),true);assert.equal(await consume(),false);assert.equal((await db.collection('mfaSessions').doc('one').get()).exists,true);
  await session.delete();assert.equal((await session.get()).exists,false);assert.equal(sourceReads,before,'deleted sessions never reappear from the old store');
  await account.set({version:3},{merge:true});assert.equal((await account.get()).data().passwordHash,'preserved');
  await assert.rejects(db.collection('users').doc('unknown').get(),/quota exhausted/,'missing profile never silently disables MFA');
  await assert.rejects(db.runTransaction(async(tx:any)=>{tx.set({namespace:'untrusted',id:'x'},{role:'super_admin'});}),/Cross-store/);
 }finally{await sql.close();}
});

test('initial recovery snapshot is atomic and cannot overwrite newer credentials',async()=>{
 const sql=new PGlite();let offline=false;
 const profiles=[{id:'alice',data:()=>({id:'alice',twoFactorEnabled:false})},{id:'bob',data:()=>({id:'bob',twoFactorEnabled:true})}];
 const source={collection:(name:string)=>({limit:()=>({get:async()=>{if(offline)throw Error('offline');return {docs:profiles};}}),doc:(id:string)=>({id,get:async()=>({exists:true,data:()=>({version:1})})})}),getAll:async()=>profiles.map(()=>({exists:true,data:()=>({version:1})}))};
 const client={query:(q:string,v?:any[])=>sql.query(q,v),release:()=>{}};const store=new PostgresAuthStore({...client,connect:async()=>client} as any,()=>source);
 try{
  await store.collection('authAccounts').doc('alice').set({version:9,passwordHash:'newer'});
  assert.equal(await store.primeExistingProfiles(),2);offline=true;
  assert.equal((await store.collection('authAccounts').doc('alice').get()).data().version,9);
  assert.equal((await store.collection('users').doc('bob').get()).data().twoFactorEnabled,true);
  assert.equal(await store.primeExistingProfiles(),2,'completed migration does not need Firestore again');
 }finally{await sql.close();}
});
