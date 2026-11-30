import assert from 'node:assert/strict';
import {test} from 'node:test';
import {preparePrivateSpace} from '../backend/huggingFaceSpace';
test('a sleeping Space wakes through a bounded health visit before any generation is submitted',async()=>{
 const calls:string[]=[];
 const ready=await preparePrivateSpace('private-key',async(url,init)=>{
  calls.push(String(url));assert.equal((init?.headers as any).authorization,'Bearer private-key');assert.equal(init?.body,undefined);assert.ok(init?.signal);
  return String(url).endsWith('/health')?new Response('',{status:503}):Response.json({runtime:{stage:'SLEEPING'}});
 });
 assert.equal(ready,false);assert.equal(calls.length,2);assert.ok(calls[1].endsWith('/health'));
});
test('a healthy Space caches readiness briefly; paused or failed Spaces are not advertised as waking',async()=>{
 let calls=0;
 const request:typeof fetch=async()=>{calls++;return Response.json({runtime:{stage:'RUNNING'}});};
 assert.equal(await preparePrivateSpace('key',request),true);assert.equal(await preparePrivateSpace('key',request),true);assert.equal(calls,1);
 for(const stage of ['PAUSED','RUNTIME_ERROR','BUILD_ERROR']) await assert.rejects(preparePrivateSpace('key',async()=>Response.json({runtime:{stage}})),/unavailable/);
 assert.equal(await preparePrivateSpace('key',async()=>Response.json({runtime:{stage:'APP_STARTING'}})),false);
});

test('a rolling container restart keeps the question pending instead of reporting a permanent failure',async()=>{
 assert.equal(await preparePrivateSpace('key',async()=>Response.json({runtime:{stage:'RUNNING_APP_STARTING'}})),false);
});


test('transient metadata outages remain retryable while denied access and cancellation still fail',async()=>{
 for(const status of [429,502,503,504])assert.equal(await preparePrivateSpace('key',async()=>new Response('',{status})),false);
 assert.equal(await preparePrivateSpace('key',async()=>{throw new TypeError('fetch failed');}),false);
 await assert.rejects(preparePrivateSpace('key',async()=>new Response('',{status:403})),/unavailable/);
 const abort=new AbortController();abort.abort();
 await assert.rejects(preparePrivateSpace('key',async()=>{throw new DOMException('cancelled','AbortError');},abort.signal),/cancelled/);
});

test('voice, text and video share a bounded ready window instead of repeating the control-plane request',async t=>{
 let now=100000,calls=0;let stage='RUNNING';t.mock.method(Date,'now',()=>now);
 const request:typeof fetch=async()=>{calls++;return Response.json({runtime:{stage}});};
 assert.equal(await preparePrivateSpace('session-key',request),true);
 now+=12000;assert.equal(await preparePrivateSpace('session-key',request),true);
 now+=17000;assert.equal(await preparePrivateSpace('session-key',request),true);
 assert.equal(calls,1);
 now+=1000;stage='APP_STARTING';assert.equal(await preparePrivateSpace('session-key',request),false);assert.equal(calls,2);
 assert.equal(await preparePrivateSpace('another-key',request),false);assert.equal(calls,3);
});
