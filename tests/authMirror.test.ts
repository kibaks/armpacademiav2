import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mirrorAuthChanges} from '../backend/authMirror';
test('compatibility copies cap Firestore sessions at five idle minutes and preserve partial profile edits',async()=>{
 let payload:any;const result=await mirrorAuthChanges([{namespace:'authSessions',id:'session'},{namespace:'users',id:'alice',data:{twoFactorEnabled:true},merge:true}],async(ns)=>ns==='authSessions'?{uid:'alice',issuedAt:100,lastActivityAt:200,expiresAt:999999}:ns==='mfaSessions'?null:{version:2},{token:async()=> 'server-only-test-token',request:async(url:any,opts:any)=>{assert.ok(String(url).startsWith('https://firestore.googleapis.com/'));payload=JSON.parse(opts.body);return new Response('{}',{status:200});}});
 assert.equal(result,true);assert.equal(payload.writes[0].update.fields.expiresAt.integerValue,'300200');assert.equal(payload.writes[1].update.fields.version.integerValue,'2');assert.deepEqual(payload.writes[2].updateMask.fieldPaths,['twoFactorEnabled']);assert.equal('password' in payload,false);
});
test('quota, network failures and timeouts cannot undo SQL authentication or retry indefinitely',async()=>{
 const change=[{namespace:'mfaSessions',id:'one',data:{authTime:1}}];
 const deps={token:async()=> 'server-only',budgetMs:20};
 assert.equal(await mirrorAuthChanges(change,async()=>null,{...deps,request:async()=>new Response('{}',{status:429})}),false);
 assert.equal(await mirrorAuthChanges(change,async()=>null,{...deps,request:async()=>{throw Error('network');}}),false);
 assert.equal(await mirrorAuthChanges(change,async()=>null,{...deps,request:async()=>new Promise(()=>{})}),false);
 let requests=0;assert.equal(await mirrorAuthChanges([{namespace:'mfaChallenges',id:'secret',data:{hash:'must-stay-in-sql'}}],async()=>null,{...deps,request:async()=>{requests++;return new Response('{}');}}),false);assert.equal(requests,0);
});
