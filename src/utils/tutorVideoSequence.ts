/** Sentence boundaries first; every word and punctuation mark stays in the narration. */
export function splitTutorVideoText(text: string): string[] {
  const normalized=text.trim();
  if(normalized.length<=180) return [normalized];
  const sentences=Array.from(new Intl.Segmenter('fr',{granularity:'sentence'}).segment(normalized),s=>s.segment.trim()).filter(Boolean);
  const parts:string[]=[];let part='';
  for(const sentence of sentences) {
    const limit=parts.length?480:180;
    if(part && part.length+sentence.length+1>limit) {parts.push(part);part='';}
    // A very long sentence still cannot exceed the worker's input limit.
    if(sentence.length>900) {
      if(part){parts.push(part);part='';}
      for(const word of sentence.split(/\s+/)) {
        if(part && part.length+word.length+1>480){parts.push(part);part='';}
        part+=(part?' ':'')+word;
      }
    } else part+=(part?' ':'')+sentence;
  }
  if(part) parts.push(part);
  return parts;
}

/** Per-part budget. It covers the engine waking up (8 to 13 min on a T4) plus one part's generation. */
export const TUTOR_VIDEO_SEGMENT_TIMEOUT_MS=15*60*1000;
export function tutorVideoSegmentSignal(stop:AbortSignal,timeoutMs=TUTOR_VIDEO_SEGMENT_TIMEOUT_MS) {
  return AbortSignal.any([stop,AbortSignal.timeout(timeoutMs)]);
}

/** How long a learner waits for a sleeping engine before the reply switches to audio. */
export const TUTOR_VIDEO_WARMING_FALLBACK_MS=30_000;
/** Raised when the engine is still waking up: the reply is read in audio instead of making the learner wait. */
export class TutorEngineAsleepError extends Error { constructor(){super('Le moteur vidéo se réveille : la réponse est lue en audio.');this.name='TutorEngineAsleepError';} }
/** Tracks continuous WARMING time; an answered poll (render, streaming, completed) resets it. */
export function createWarmingWatch(limitMs=TUTOR_VIDEO_WARMING_FALLBACK_MS,now:()=>number=Date.now) {
  let since:number|null=null;
  return (warming:boolean)=>{
    if(!warming){since=null;return false;}
    since??=now();
    return now()-since>=limitMs;
  };
}

/** Before any video is on screen, an unavailable engine (asleep, paused, failed, too slow) means the reply is read in audio. A stop by the learner never does. */
export function readReplyInAudio(error:unknown,videoShown:boolean) {
  if(videoShown)return false;
  return !(error instanceof DOMException&&error.name==='AbortError');
}

/** One current segment and one lookahead. Prefetch failures surface at the boundary. */
export function createTutorVideoSequence<T>(parts:string[],prepare:(text:string,index:number)=>Promise<T>) {
  let index=0;
  const pending=new Map<number,Promise<T>>(),ready=new Set<number>();
  const load=(n:number)=>{
    let job=pending.get(n);
    if(!job){job=prepare(parts[n],n).then(value=>{ready.add(n);return value;}).catch(error=>{pending.delete(n);throw error;});pending.set(n,job);}
    return job;
  };
  return {
    get index(){return index;},
    get total(){return parts.length;},
    isReady:(n:number)=>ready.has(n),
    load:()=>load(index),
    prefetch:()=>{if(index+1<parts.length)void load(index+1).catch(()=>{});},
    advance:()=>{
      if(index+1>=parts.length)return null;
      pending.delete(index);ready.delete(index);index++;
      return load(index);
    },
  };
}
