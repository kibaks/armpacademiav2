import {PGlite} from '@electric-sql/pglite';
import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PostgresAuthStore} from '../backend/authStore';
import {services} from '../backend/services';
import {authRouter} from '../backend/auth';
test('Google login and one-use MFA continue with Firestore writes unavailable; idle and SQL failures fail closed',async()=>{
 const sql=new PGlite();let sqlDown=false,sourceWrites=0;
 const uid='recovery-user',now=Date.now();
 const docs:any={users:{[uid]:{id:uid,email:'test@example.com',role:'particulier',name:'Recovery',twoFactorEnabled:true}},authAccounts:{[uid]:{version:1,registeredAt:now}}};
 const source={collection:(name:string)=>({doc:(id:string)=>({get:async()=>({exists:!!docs[name]?.[id],data:()=>docs[name]?.[id]}),set:async()=>{sourceWrites++;throw Error('Firestore quota');}}),where:()=>({get:async()=>({docs:[]})})})};
 const client={query:async(q:string,v?:any[])=>{if(sqlDown)throw Object.assign(Error('SQL unavailable'),{code:'ECONNREFUSED'});return sql.query(q,v);},release:()=>{}};
 const store=new PostgresAuthStore({...client,connect:async()=>client} as any,()=>source);
 const {auth,db}=services();mock.method(db,'collection',(name:string)=>store.collection(name));mock.method(db,'runTransaction',(fn:any)=>store.runTransaction(fn));
 mock.method(auth,'getUser',async()=>({uid,email:'test@example.com',displayName:'Recovery',customClaims:{role:'particulier'},metadata:{creationTime:new Date(now).toISOString()}}));
 mock.method(auth,'verifyIdToken',async()=>({uid,email:'test@example.com',email_verified:true,auth_time:Math.floor(Date.now()/1000),firebase:{sign_in_provider:'google.com'}}));
 mock.method(auth,'createCustomToken',async()=> 'server-bridge');
 process.env.JWT_SECRET='test-recovery-secret-with-more-than-32-bytes';process.env.APP_ORIGIN='https://academia.example.com';process.env.RESEND_API_KEY='test-no-real-email';process.env.AUTH_EMAIL_FROM='Academia <otp@example.com>';
 const originalFetch=globalThis.fetch;let otp='';mock.method(globalThis,'fetch',async(url:any,options:any)=>{if(String(url).startsWith('https://api.resend.com/')){otp=JSON.parse(options.body).text.match(/\d{6}/)?.[0]||'';return new Response('{}',{status:200});}return originalFetch(url,options);});
 const app=express();app.use(express.json());app.use('/api',authRouter);const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));
 const base=`http://127.0.0.1:${(server.address() as any).port}/api`;
 let cookie='';const request=(path:string,body?:any)=>originalFetch(base+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json',Origin:'https://academia.example.com',Cookie:cookie},...(body?{body:JSON.stringify(body)}:{})});
 try{
  const login=await request('/auth/google',{idToken:'verified-by-fixture'});assert.equal(login.status,200);cookie=login.headers.get('set-cookie')!.split(';')[0];
  assert.equal((await request('/auth/session')).status,403);
  assert.equal((await request('/2fa/send',{})).status,200);assert.match(otp,/^\d{6}$/);
  assert.equal((await request('/2fa/verify',{code:otp})).status,200);assert.equal((await request('/2fa/verify',{code:otp})).status,400);
  const session=await request('/auth/session');assert.equal(session.status,200);assert.equal((await session.json()).profile.id,uid);assert.equal(sourceWrites,0);
  const row=await sql.query<{id:string}>("SELECT id FROM academia_auth_documents WHERE namespace='authSessions'");await store.collection('authSessions').doc(row.rows[0].id).update({lastActivityAt:Date.now()-300001});
  assert.equal((await request('/auth/activity',{})).status,401);
  sqlDown=true;assert.equal((await request('/auth/session')).status,503,'SQL failure must not restore the old Firestore session');
 }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));mock.restoreAll();await sql.close();}
});
