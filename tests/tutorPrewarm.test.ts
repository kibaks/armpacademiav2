import assert from 'node:assert/strict';
import {test} from 'node:test';
import express from 'express';
import {createTutorPrewarm} from '../src/utils/tutorPrewarm';
import {createTutorWarmupRouter} from '../backend/tutorWarmup';

test('login, course opening and typing share one wakeup per learner per minute without an interval',async()=>{
 let time=0,calls=0;const wake=createTutorPrewarm(()=>time);const request=async()=>{calls++;};
 await Promise.all([wake('user-a',request),wake('user-a',request)]);assert.equal(calls,1);
 time=59999;await wake('user-a',request);assert.equal(calls,1);
 time=60000;await wake('user-a',request);assert.equal(calls,2);
 await wake('user-b',request);assert.equal(calls,3);
 await wake(undefined,request);assert.equal(calls,3);
 await wake('user-c',async()=>{throw Error('offline');});
});

test('private wakeup uses a bounded health probe and never returns provider credentials',async()=>{
 const env={TUTOR_LLM_PROVIDER:'huggingface',HF_MUSETALK_URL:'https://example.endpoints.huggingface.cloud',HF_MUSETALK_TOKEN:'private-test-key'};
 for(const status of [200,503,403]) {
  let calls=0;
  const app=express();app.use('/api/ai',createTutorWarmupRouter(env,async(url,init)=>{
   calls++;assert.equal(String(url),'https://example.endpoints.huggingface.cloud/health');assert.equal((init?.headers as any).authorization,'Bearer private-test-key');assert.ok(init?.signal);assert.equal(init?.redirect,'error');return new Response('',{status});
  }));
  const server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));
  try {
   const address=server.address() as any;
   const response=await fetch(`http://127.0.0.1:${address.port}/api/ai/tutor/wake`,{method:'POST'});
   assert.equal(response.status,status===200?200:status===503?202:503);assert.equal(calls,1);assert.equal(response.headers.get('Cache-Control'),'no-store');assert.doesNotMatch(await response.text(),/private-test-key|endpoints.huggingface/);
  } finally {server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
 }
});

test('login readiness waits for both speech and video; pending jobs are never submitted twice',async()=>{
 const env={TUTOR_LLM_PROVIDER:'huggingface',HF_MUSETALK_URL:'https://kibaks-academia-engine-build.hf.space',HF_MUSETALK_TOKEN:'private-test-key',MUSETALK_PROVIDER:'huggingface',TUTOR_VIDEO_ENABLED:'true'};
 let state='absent',submits=0;
 const app=express();app.use(createTutorWarmupRouter(env,async(url,init)=>{
  if(String(url).endsWith('/health'))return Response.json({ready:true});
  const body=JSON.parse(String(init?.body)).inputs;
  if(body.operation==='/jobs') {submits++;assert.equal(body.body.speech.language,'fr');state='PENDING';return Response.json({statusCode:202,body:{}});}
  assert.match(body.operation,/^\/jobs\/[a-f0-9]{64}$/);
  return Response.json({statusCode:state==='absent'?404:200,body:{status:state}});
 }));
 const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));
 const url=`http://127.0.0.1:${(server.address() as any).port}/tutor/wake`;
 try{
  for(let i=0;i<2;i++){const response=await fetch(url,{method:'POST'});assert.equal(response.status,202);const startup=await response.json();assert.equal(startup.phase,'media');assert.deepEqual(startup.services,{llm:true,audio:true,video:false});}
  assert.equal(submits,1);
  state='COMPLETED';const response=await fetch(url,{method:'POST'});assert.equal(response.status,200);assert.equal((await response.json()).ready,true);assert.equal(submits,1);
 }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});


test('current worker reports model readiness without generating a probe video',async()=>{
 const env={TUTOR_LLM_PROVIDER:'huggingface',HF_MUSETALK_URL:'https://kibaks-academia-engine-build.hf.space',HF_MUSETALK_TOKEN:'private-test-key',TUTOR_VIDEO_ENABLED:'true'};
 let services={llm:false,audio:true,video:false},calls=0;
 const app=express();app.use(createTutorWarmupRouter(env,async(url)=>{
  calls++;assert.match(String(url),/\/health$/);return Response.json({ready:false,services});
 }));
 const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));
 try {
  const url=`http://127.0.0.1:${(server.address() as any).port}/tutor/wake`;
  for(const expected of [false,false,true]) {
   const response=await fetch(url,{method:'POST'}),data=await response.json();
   assert.equal(response.status,expected?200:202);assert.equal(data.ready,expected);
   assert.deepEqual(data.services,services);
   services=services.llm?{llm:true,audio:true,video:true}:{llm:true,audio:true,video:false};
  }
  assert.equal(calls,3);
 } finally {server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});

test('with text on Inference Providers, the voice and video Space is still woken and polled',async()=>{
 const env={TUTOR_LLM_PROVIDER:'hf-router',HF_TOKEN:'router-key',MUSETALK_PROVIDER:'huggingface',HF_MUSETALK_URL:'https://kibaks-academia-engine-build.hf.space',HF_MUSETALK_TOKEN:'private-test-key',TUTOR_VIDEO_ENABLED:'true'};
 let services={llm:false,audio:false,video:false},calls=0;
 const app=express();app.use(createTutorWarmupRouter(env,async(url,init)=>{
  calls++;assert.equal(String(url),'https://kibaks-academia-engine-build.hf.space/health');assert.equal((init?.headers as any).authorization,'Bearer private-test-key');
  return Response.json({ready:false,services});
 }));
 const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));
 try {
  const url=`http://127.0.0.1:${(server.address() as any).port}/tutor/wake`;
  let response=await fetch(url,{method:'POST'}),data=await response.json();
  assert.notEqual(data.enabled,false);assert.equal(response.status,202);assert.equal(data.phase,'media');
  // The Space's own text model does not gate readiness: the router answers the text.
  assert.deepEqual(data.services,{llm:true,audio:false,video:false});
  services={llm:false,audio:true,video:true};
  response=await fetch(url,{method:'POST'});data=await response.json();
  assert.equal(response.status,200);assert.equal(data.ready,true);assert.equal(calls,2);
 } finally {server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});

test('wakeup stays off when no voice and video Space is configured',async()=>{
 const app=express();app.use(createTutorWarmupRouter({TUTOR_LLM_PROVIDER:'hf-router',HF_TOKEN:'router-key'},async()=>{assert.fail('No request expected');}));
 const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));
 try {
  const response=await fetch(`http://127.0.0.1:${(server.address() as any).port}/tutor/wake`,{method:'POST'});
  assert.equal(response.status,200);assert.equal((await response.json()).enabled,false);
 } finally {server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
