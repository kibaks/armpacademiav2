import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createTutorVideoSequence,createWarmingWatch,readReplyInAudio,splitTutorVideoText,TutorEngineAsleepError,TUTOR_VIDEO_WARMING_FALLBACK_MS,tutorVideoSegmentSignal,TUTOR_VIDEO_SEGMENT_TIMEOUT_MS} from '../src/utils/tutorVideoSequence';

test('long narration preserves every word, condition and accent; short replies remain one video',()=>{
 const sentence='Les prestations intellectuelles constituent un type de marché public. Conservez les conditions et les exceptions ; ne changez aucun montant ni délai. ';
 const text=sentence.repeat(12).trim();const parts=splitTutorVideoText(text);
 assert.ok(parts.length>1);assert.equal(parts.join(' ').replace(/\s+/g,' '),text.replace(/\s+/g,' '));
 assert.ok(parts[0].length<text.length/3);assert.deepEqual(splitTutorVideoText('Bonjour !'),['Bonjour !']);
 assert.ok(splitTutorVideoText('Un mot très long. '.repeat(500)).every(p=>p.length<=900));
});
test('playback only prepares one following part, reusing its job at the boundary',async()=>{
 const calls:number[]=[];const q=createTutorVideoSequence(['premier','deuxième','troisième'],async(t,i)=>{calls.push(i);return t;});
 assert.equal(await q.load(),'premier');q.prefetch();q.prefetch();
 await Promise.resolve();assert.deepEqual(calls,[0,1]);
 assert.equal(await q.advance(),'deuxième');assert.deepEqual(calls,[0,1]);
 q.prefetch();assert.equal(await q.advance(),'troisième');assert.equal(q.advance(),null);
 assert.deepEqual(calls,[0,1,2]);
});
test('a failed lookahead can be retried and never skips a part',async()=>{
 let attempts=0;const q=createTutorVideoSequence(['début','suite'],async(t,i)=>{if(i===1&&++attempts<3)throw Error('network');return t;});
 await q.load();q.prefetch();await new Promise(resolve=>setImmediate(resolve));
 await assert.rejects(q.advance()!,/network/);assert.equal(q.index,1);
 assert.equal(await q.load(),'suite');assert.equal(q.index,1);
});

test('a medium explanation starts with one short complete sentence while keeping its full continuation',()=>{
 const first='Le marché de fournitures concerne la livraison de biens à l’autorité contractante.';
 const next='Une prestation intellectuelle mobilise principalement une expertise pour une étude, un conseil ou une analyse.';
 const text=first+' '+next;
 assert.ok(text.length<420);assert.ok(text.length>180);
 const parts=splitTutorVideoText(text);
 assert.deepEqual(parts,[first,next]);assert.equal(parts.join(' '),text);
});

test('each part of a long answer gets its own time budget, and stopping the reply ends it',async()=>{
 const stop=new AbortController();
 const first=tutorVideoSegmentSignal(stop.signal,20);
 await new Promise(resolve=>setTimeout(resolve,40));
 assert.ok(first.aborted);assert.equal((first.reason as DOMException).name,'TimeoutError');
 // A part requested after the first one timed out still has its full budget.
 const next=tutorVideoSegmentSignal(stop.signal,20);assert.equal(next.aborted,false);
 stop.abort();assert.ok(next.aborted);assert.notEqual((next.reason as DOMException)?.name,'TimeoutError');
 assert.ok(TUTOR_VIDEO_SEGMENT_TIMEOUT_MS>13*60*1000);
});

test('a reply switches to audio only after the engine has kept waking up for 30 seconds',()=>{
 let t=0;const asleep=createWarmingWatch(30_000,()=>t);
 assert.equal(asleep(true),false);t=29_000;assert.equal(asleep(true),false);
 // A rendering engine is awake: a normal 40-second first part never falls back.
 t=35_000;assert.equal(asleep(false),false);t=60_000;assert.equal(asleep(false),false);
 assert.equal(asleep(true),false);t=90_000;assert.equal(asleep(true),true);
 assert.equal(new TutorEngineAsleepError().name,'TutorEngineAsleepError');
 assert.equal(TUTOR_VIDEO_WARMING_FALLBACK_MS,30_000);
});

test('before any video is shown, an unavailable engine is read in audio; a stop by the learner or a later part is not',()=>{
 assert.equal(readReplyInAudio(new Error('Private Space unavailable'),false),true);
 assert.equal(readReplyInAudio(new TutorEngineAsleepError(),false),true);
 assert.equal(readReplyInAudio(new DOMException('Timeout','TimeoutError'),false),true);
 assert.equal(readReplyInAudio(new DOMException('Aborted','AbortError'),false),false);
 assert.equal(readReplyInAudio(new Error('La vidéo est indisponible.'),true),false);
});
