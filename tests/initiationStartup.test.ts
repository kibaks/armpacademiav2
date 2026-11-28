import {test,mock} from 'node:test';
import assert from 'node:assert/strict';
import {prepareInitiationVideos,generatedInitiationVideo,clearGeneratedInitiationVideos} from '../src/utils/initiationVideoBackground';
test('startup restores downloaded videos without submitting generation before media readiness',async()=>{
 const oldCache=Object.getOwnPropertyDescriptor(globalThis,'caches'),oldLocation=Object.getOwnPropertyDescriptor(globalThis,'location');let reads=0,requests=0;
 Object.defineProperty(globalThis,'location',{configurable:true,value:{origin:'https://academia.example.com'}});
 Object.defineProperty(globalThis,'caches',{configurable:true,value:{open:async()=>({match:async()=>{reads++;return reads===2?new Response(new Blob(['cached MP4'],{type:'video/mp4'})):undefined;}})}});
 mock.method(globalThis,'fetch',async()=>{requests++;throw Error('Must not submit GPU work during startup');});
 try{
  await prepareInitiationVideos([{id:'INIT-99',lessons:[{content:'missing course'},{content:'downloaded course'}]}] as any,'alice',new AbortController().signal,{generate:false});
  assert.equal(reads,2);assert.equal(requests,0);assert.ok(generatedInitiationVideo('INIT-99',1,'downloaded course')?.startsWith('blob:'));
 }finally{clearGeneratedInitiationVideos();mock.restoreAll();if(oldCache)Object.defineProperty(globalThis,'caches',oldCache);else delete (globalThis as any).caches;if(oldLocation)Object.defineProperty(globalThis,'location',oldLocation);else delete (globalThis as any).location;}
});
