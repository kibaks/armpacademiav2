import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readSpeechResponse,terminalSpeechStatus} from '../src/utils/speechResponse';

test('voice download retains its deadline after headers and cancels a stalled body',async()=>{
 let aborted=false;
 const request=async(signal:AbortSignal)=>{
   signal.addEventListener('abort',()=>{aborted=true;});
   return new Response(new ReadableStream({start(c){c.enqueue(new TextEncoder().encode('{"audioData":"'));}}));
 };
 await assert.rejects(readSpeechResponse(request,20),/timed out/);
 assert.equal(aborted,true);
});
test('a complete voice payload is returned without cancelling it',async()=>{
 let signal!:AbortSignal;
 const result=await readSpeechResponse(async s=>{signal=s;return Response.json({audioData:'test',provider:'piper'});},1000);
 assert.equal(result.data.audioData,'test');
 assert.equal(signal.aborted,false);
});
test('temporary server failures permit the bounded retry; account and quota failures stop',async()=>{
 const result=await readSpeechResponse(async()=>new Response('unavailable',{status:503}),1000);
 assert.equal(result.data,null);
 assert.equal(terminalSpeechStatus(result.response.status),false);
 for(const status of [401,403,422,429])assert.equal(terminalSpeechStatus(status),true);
});
