import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createOperationsRouter} from '../backend/operations';

test('AI revision requires staff and module scope, returns a reviewable draft and never saves it',async()=>{
 let calls=0,cold=false;
 const profiles:any={admin:{id:'admin',role:'super_admin'},owner:{id:'owner',role:'formateur'},other:{id:'other',role:'formateur'},learner:{id:'learner',role:'particulier'}};
 const course={id:'custom-published',authorId:'owner',title:'Préparer un marché',lessons:[],quiz:[]};
 const db={collection:(name:string)=>({doc:(id:string)=>({get:async()=>({exists:!!profiles[id],data:()=>profiles[id]})}),get:async()=>({docs:name==='courses'?[{id:course.id,data:()=>course}]:[]})})};
 const app=express();app.use(express.json());app.use(createOperationsRouter({db,authenticate:(req:any,res,next)=>{const uid=req.get('X-User');if(!uid)return void res.status(401).json({error:'auth'});req.identity={uid};next();},generate:async(prompt)=>{calls++;assert.match(prompt,/autorité contractante/);assert.match(prompt,/Simplifier/);if(cold)throw Error('QWEN_HTTP_503');return 'Texte pédagogique révisé pour le formateur.';}}));
 const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));
 const url=`http://127.0.0.1:${(server.address() as any).port}/revise-lesson`;
 const body={courseId:course.id,title:course.title,content:'L’autorité contractante définit son besoin avant la consultation.',instruction:'Simplifier et ajouter un exemple.',legalRef:'Support du cours'};
 const send=(user?:string,patch={})=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...(user?{'X-User':user}:{})},body:JSON.stringify({...body,...patch})});
 try {
   assert.equal((await send()).status,401);
   assert.equal((await send('learner')).status,403);
   assert.equal((await send('other')).status,403);assert.equal(calls,0);
   assert.equal((await send('owner',{instruction:'x'})).status,400);assert.equal(calls,0);
   for(const user of ['owner','admin']){const response=await send(user);assert.equal(response.status,200);const data=await response.json();assert.equal(data.reviewRequired,true);assert.equal(data.source,'local-qwen');assert.match(data.content,/révisé/);}
   cold=true;const warming=await send('owner');assert.equal(warming.status,503);assert.equal((await warming.json()).code,'TUTOR_WARMING');
 } finally {server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
