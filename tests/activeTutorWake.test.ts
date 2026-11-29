import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createActiveTutorWake,ACTIVE_TUTOR_WAKE_MS} from '../src/utils/activeTutorWake';

test('login is not duplicated; real activity maintains the engine at most every five minutes', async()=>{
 let time=0,calls=0;const wake=createActiveTutorWake(()=>time);
 const request=async()=>{calls++;};
 await wake(request);assert.equal(calls,0);
 time=ACTIVE_TUTOR_WAKE_MS-1;await wake(request);assert.equal(calls,0);
 time++;await Promise.all([wake(request),wake(request),wake(request)]);assert.equal(calls,1);
 // Advancing time alone never sends anything. A later user action is required.
 time+=ACTIVE_TUTOR_WAKE_MS*3;assert.equal(calls,1);
 await wake(request);assert.equal(calls,2);
});

test('a slow or failed wake cannot flood requests or interrupt session activity', async()=>{
 let time=0,calls=0;const wake=createActiveTutorWake(()=>time);
 time=ACTIVE_TUTOR_WAKE_MS;
 let release!:()=>void;const waiting=new Promise<void>(resolve=>{release=resolve;});
 const first=wake(async()=>{calls++;await waiting;throw Error('offline');});
 time+=ACTIVE_TUTOR_WAKE_MS;await wake(async()=>{calls++;});assert.equal(calls,1);
 release();await first;
 await wake(async()=>{calls++;});assert.equal(calls,2);
 await wake(async()=>{calls++;});assert.equal(calls,2);
});
