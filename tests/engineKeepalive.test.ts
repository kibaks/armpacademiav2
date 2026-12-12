import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
// @ts-ignore plain JS Vercel function
import {keepEngineAwake} from '../api/engine-keepalive.js';

const env={MUSETALK_PROVIDER:'huggingface',HF_MUSETALK_TOKEN:'private-test-key'};

test('office-hours keepalive visits the private Space health page with its own key',async()=>{
 let calls=0;
 const result=await keepEngineAwake({env,request:async(url:any,init:any)=>{calls++;assert.equal(url,'https://kibaks-academia-engine-build.hf.space/health');assert.equal(init.headers.authorization,'Bearer private-test-key');assert.equal(init.redirect,'error');return new Response('{}',{status:200});}});
 assert.equal(result,'awake');assert.equal(calls,1);
 assert.equal(await keepEngineAwake({env,request:async()=>new Response('',{status:503})}),'waking-503');
 assert.equal(await keepEngineAwake({env,request:async()=>{throw new TypeError('offline');}}),'waking-unreachable');
});

test('keepalive skips stale deliveries and unconfigured environments without any request',async()=>{
 const never=async()=>{assert.fail('No request expected');};
 const now=Date.parse('2026-12-14T10:00:00Z');
 assert.equal(await keepEngineAwake({env,request:never,now,scheduledAt:new Date(now-30*60_000)}),'skipped-stale');
 assert.equal(await keepEngineAwake({env:{},request:never}),'skipped-unconfigured');
});

test('the schedule runs every 15 minutes on weekday office hours in Kinshasa, as a private function',()=>{
 const config=JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url),'utf8'));
 assert.deepEqual(config.schedules['engine-keepalive'],{schedule:'*/15 7-16 * * 1-5',timezone:'Africa/Kinshasa',function:'api/engine-keepalive'});
 assert.deepEqual(config.functions['api/engine-keepalive.js'].experimentalTriggers,[{type:'schedule/v1beta'}]);
});
