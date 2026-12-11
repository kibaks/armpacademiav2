import { createHash } from 'node:crypto';
import {Router} from 'express';
import {qwenTutorConfig} from './qwenTutor.js';
import {trustedHuggingFaceEndpoint} from './huggingFaceEndpoint.js';

/** The GPU Space that speaks and films the tutor. It must be woken even when the text
 *  comes from Inference Providers (TUTOR_LLM_PROVIDER=hf-router), which needs no wake-up. */
export function mediaEngineConfig(env: NodeJS.ProcessEnv) {
  if (env.MUSETALK_PROVIDER === 'huggingface' && env.HF_MUSETALK_TOKEN) {
    try {
      const url = new URL(env.HF_MUSETALK_URL || '');
      if (trustedHuggingFaceEndpoint(url)) return {url: url.href, key: env.HF_MUSETALK_TOKEN, textElsewhere: env.TUTOR_LLM_PROVIDER === 'hf-router'};
    } catch { /* not configured */ }
  }
  const config = qwenTutorConfig(env);
  return config && 'provider' in config && config.provider === 'huggingface' ? {url: config.url, key: config.key, textElsewhere: false} : null;
}

/** Mounted after app authentication. One health request wakes the existing GPU. */
export function createTutorWarmupRouter(env: NodeJS.ProcessEnv = process.env, request: typeof fetch = fetch) {
  const router = Router();
  router.post('/tutor/wake', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const config = mediaEngineConfig(env);
    if (!config) return res.status(200).json({enabled:false});
    try {
      const response = await request(new URL('/health', config.url), {
        headers:{authorization:`Bearer ${config.key}`}, redirect:'error', signal:AbortSignal.timeout(5000),
      });
      if (response.ok) {
        const health=await response.clone().json().catch(()=>null);
        if(health?.services && ['llm','audio','video'].every(name=>typeof health.services[name]==='boolean')) {
          // With hf-router the text never waits on this Space, so only voice and video count.
          const services={llm:config.textElsewhere || health.services.llm,audio:health.services.audio,video:health.services.video};
          const ready=services.llm && services.audio && (env.TUTOR_VIDEO_ENABLED!=='true' || services.video);
          return res.status(ready?200:202).json({ready,phase:ready?'ready':services.llm?'media':'allocation',services});
        }
        if(env.MUSETALK_PROVIDER==='huggingface' && env.TUTOR_VIDEO_ENABLED==='true') {
          const endpoint=new URL(config.url),signal=AbortSignal.timeout(7000);
          const services={llm:true,audio:true,video:false};
          const id=createHash('sha256').update('academia-login-media-probe-v1').digest('hex');
          // A successful authenticated health probe already proves this container
          // is awake. Avoid another control-plane round trip for every poll.
          const remote=async(path:string,body?:unknown)=>{
            const response=await request(endpoint.href,{method:'POST',headers:{authorization:`Bearer ${config.key}`,'content-type':'application/json'},body:JSON.stringify({inputs:{operation:path,method:body?'POST':'GET',...(body?{body}:{})}}),signal,redirect:'error'});
            if(!response.ok)return response;
            const payload=await response.json();
            if(!Number.isInteger(payload.statusCode)||payload.statusCode<200||payload.statusCode>599)throw Error('Invalid readiness response');
            return Response.json(payload.body||{},{status:payload.statusCode});
          };
          try {
            const status=await remote('/jobs/'+id);
            if(status.ok) {
              const job=await status.json();
              if(job.status==='COMPLETED')return res.json({ready:true,phase:'ready',services:{llm:true,audio:true,video:true}});
              if(job.status==='FAILED')await remote('/jobs/'+id+'/retry',{});
            } else if(status.status===404) {
              await remote('/jobs',{id,speech:{text:'Bonjour.',language:'fr',voice:'vivienne'}});
            }
            return res.status(202).json({ready:false,phase:'media',services});
          } catch {return res.status(202).json({ready:false,phase:'media',services});}
        }
        return res.json({ready:true,phase:'ready'});
      }
      if (response.status===503 || response.status===429) return res.status(202).json({ready:false,phase:'allocation'});
      return res.status(503).json({ready:false});
    } catch {
      // Best effort only: a cold allocation can outlast this lightweight probe.
      return res.status(202).json({ready:false,phase:'allocation'});
    }
  });
  return router;
}
