import {test} from 'node:test';
import assert from 'node:assert/strict';
import {saveVideoPayload,loadVideoPayload} from '../backend/huggingFaceTutorVideo';

test('tutor media uses private Blob with job isolation and cleans up a failed metadata write',async()=>{
 const previous=process.env.BLOB_STORE_ID;process.env.BLOB_STORE_ID='test';
 const id='a'.repeat(64),bytes=Buffer.from('private tutor media');let job:any={},deleted='';
 const ref={id,update:async(p:any)=>{job={...job,...p};},collection:()=>{throw Error('Binary must not reach Firestore');}};
 const ops={put:async(path:string,_bytes:any,options:any)=>{assert.equal(options.access,'private');assert.deepEqual(_bytes,bytes);return {pathname:path} as any;},del:async(path:any)=>{deleted=path;}};
 try{
  await saveVideoPayload(ref,'video',bytes,ops as any);assert.equal(job.videoBytes,bytes.length);assert.ok(job.videoBlobPath.startsWith(`academia/tutor/${id}/`));
  let reads=0;const reader={get:async()=>{reads++;return {statusCode:200,stream:new ReadableStream({start(c){c.enqueue(bytes);c.close();}})} as any;}};
  assert.deepEqual(await loadVideoPayload(ref,job,'video',reader as any),bytes);
  await assert.rejects(loadVideoPayload(ref,{...job,videoBlobPath:`academia/tutor/${'b'.repeat(64)}/video.mp4`},'video',reader as any),/Invalid media path/);assert.equal(reads,1);
  await assert.rejects(loadVideoPayload(ref,{...job,videoBytes:999},'video',reader as any),/Incomplete/);
  await assert.rejects(saveVideoPayload({...ref,update:async()=>{throw Error('metadata unavailable');}},'audio',bytes,ops as any),/metadata unavailable/);assert.ok(deleted.endsWith('/audio.mp3'));
 }finally{if(previous===undefined)delete process.env.BLOB_STORE_ID;else process.env.BLOB_STORE_ID=previous;}
});

test('existing Firestore media remains readable',async()=>{
 const bytes=Buffer.from('legacy recording');const ref={collection:()=>({doc:()=>({get:async()=>({data:()=>({data:bytes.toString('base64')})})})})};
 assert.deepEqual(await loadVideoPayload(ref,{audioParts:1,audioBytes:bytes.length},'audio'),bytes);
});

test('cleanup preserves completed recordings and migrates their old one-day expiry',async()=>{
 const {purgeExpiredVideoCache}=await import('../backend/huggingFaceTutorVideo');
 let patch:any;let removed=false;
 const entry={id:'a'.repeat(64),data:()=>({status:'COMPLETED',videoParts:1,videoBytes:8}),ref:{update:async(value:any)=>{patch=value;},delete:async()=>{removed=true;}}};
 const query:any={where:()=>query,limit:()=>query,get:async()=>({docs:[entry]})};
 await purgeExpiredVideoCache({collection:()=>query});
 assert.equal(removed,false);assert.equal(patch.hfCacheExpiresAt,Number.MAX_SAFE_INTEGER);
});

test('tutor media is stored in Neon storage under the job key and read back intact',async()=>{
 const id='c'.repeat(64),bytes=Buffer.from('neon tutor recording');let job:any={};const objects=new Map<string,Buffer>();let removed='';
 const store={put:async(key:string,value:Buffer,type:string)=>{assert.equal(type,'video/mp4');objects.set(key,value);},get:async(key:string)=>objects.get(key)??null,del:async(key:string)=>{removed=key;objects.delete(key);}};
 const ref={id,update:async(p:any)=>{job={...job,...p};},collection:()=>{throw Error('Binary must not reach Firestore');}};
 const blob={put:async()=>{throw Error('Blob must not be used');},del:async()=>{}};
 await saveVideoPayload(ref,'video',bytes,blob as any,store);
 assert.equal(job.videoObjectKey,`academia/tutor/${id}/video.mp4`);assert.equal(job.videoBytes,bytes.length);
 assert.deepEqual(await loadVideoPayload(ref,job,'video',undefined as any,store),bytes);
 await assert.rejects(loadVideoPayload(ref,{...job,videoObjectKey:`academia/tutor/${'d'.repeat(64)}/video.mp4`},'video',undefined as any,store),/Invalid media path/);
 await assert.rejects(loadVideoPayload(ref,{...job,videoBytes:1},'video',undefined as any,store),/Incomplete/);
 objects.clear();await assert.rejects(loadVideoPayload(ref,job,'video',undefined as any,store),/Missing media/);
 await assert.rejects(saveVideoPayload({...ref,update:async()=>{throw Error('metadata unavailable');}},'video',bytes,blob as any,store),/metadata unavailable/);
 assert.equal(removed,`academia/tutor/${id}/video.mp4`);
});

test('once Neon storage is configured, recordings left in Vercel Blob are generated again',async()=>{
 const {retainedTutorVideo}=await import('../backend/huggingFaceTutorVideo');
 const neon={NEON_S3_ENDPOINT:'https://example.storage.neon.tech',NEON_S3_BUCKET:'b',NEON_S3_ACCESS_KEY_ID:'k',NEON_S3_SECRET_ACCESS_KEY:'s'};
 const blobJob={status:'COMPLETED',videoBlobPath:`academia/tutor/${'a'.repeat(64)}/video-x.mp4`};
 assert.equal(retainedTutorVideo(blobJob,{}),true);
 assert.equal(retainedTutorVideo(blobJob,neon),false);
 assert.equal(retainedTutorVideo({status:'COMPLETED',videoObjectKey:'academia/tutor/x/video.mp4'},neon),true);
});
