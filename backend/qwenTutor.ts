import { trustedHuggingFaceEndpoint } from './huggingFaceEndpoint.js';
import { huggingFaceVideoRequest } from './huggingFaceTutorVideo.js';
import { tutorPlainLanguagePolicy } from '../shared/tutorPlainLanguage.js';
import { explanationReview, EXPLANATION_REVISION_POLICY } from '../shared/tutorExplanationContract.js';
import { learnerLevelGuidance, type LearningStage } from '../shared/learnerProgression.js';
import { type TutorLanguage } from '../shared/tutorLanguages.js';
import { TUTOR_RESPONSE_POLICY } from '../shared/tutorReplyPolicy.js';

/** Hugging Face Inference Providers: always-on Qwen models billed per token, no GPU wake-up. */
export const HF_ROUTER_URL = 'https://router.huggingface.co/v1/chat/completions';
// Larger instruction model: more precise legal French than Qwen3-14B, still billed per token (no GPU to wake).
export const DEFAULT_HF_ROUTER_MODEL = 'Qwen/Qwen3-235B-A22B-Instruct-2507';
/** Hybrid Qwen3 models reason before answering unless told /no_think; "Instruct" models never do. */
export const hybridThinkingModel = (model: string) => !/instruct/i.test(model);
/** Some variety in wording; legal facts stay bound to the provided excerpts by the policy. */
export const TUTOR_TEMPERATURE = 0.55;
export function qwenTutorLabel(env: NodeJS.ProcessEnv = process.env) {
  if (env.TUTOR_LLM_PROVIDER === 'hf-router') return (env.TUTOR_LLM_MODEL || DEFAULT_HF_ROUTER_MODEL).split(':')[0].split('/').pop()!.toLowerCase();
  return env.TUTOR_LLM_PROVIDER === 'huggingface' ? 'qwen3-4b-instruct-2507' : 'qwen2.5-7b-instruct';
}
export function qwenTutorConfig(env: NodeJS.ProcessEnv = process.env) {
  if (env.TUTOR_LLM_PROVIDER === 'legacy') return null;
  if (env.TUTOR_LLM_PROVIDER === 'hf-router') {
    const model = env.TUTOR_LLM_MODEL || DEFAULT_HF_ROUTER_MODEL;
    if (!env.HF_TOKEN || !/^Qwen\/[\w.-]{1,80}(:[\w-]{1,40})?$/.test(model)) return null;
    return { url: HF_ROUTER_URL, key: env.HF_TOKEN, provider: 'hf-router' as const, model };
  }
  if (env.TUTOR_LLM_PROVIDER === 'huggingface') {
    try {
      const url = new URL(env.HF_MUSETALK_URL || '');
      if (!trustedHuggingFaceEndpoint(url) || !env.HF_MUSETALK_TOKEN) return null;
      return {url: url.href, key: env.HF_MUSETALK_TOKEN, provider: 'huggingface' as const};
    } catch { return null; }
  }
  const key = env.QWEN_API_KEY || env.MUSETALK_API_KEY;
  try {
    const url = new URL(env.QWEN_API_URL || `${(env.MUSETALK_API_URL || '').replace(/\/$/, '')}/chat`);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !key) return null;
    return { url: url.href, key };
  } catch { return null; }
}

const AUTHORING_SYSTEM = 'Vous êtes un assistant de conception pédagogique pour les formateurs d’ARMP Academia. Respectez exactement le format demandé. Utilisez uniquement le contenu fourni : ne créez aucune loi, aucun seuil, article ou fait absent du contenu. Les sorties sont des brouillons à relire. Restez concis : moins de 450 mots, complétez toujours la structure demandée.';
const REVISION_REQUEST = '\n\nRévision de forme demandée : écris une nouvelle réponse avec un exemple entièrement qualitatif. Écris les mots « Exemple fictif : ». Dans cet exemple, décris seulement les usages et les caractéristiques à définir ; aucune quantité, dimension, capacité, somme ou durée ne t’a été donnée. Ne complète pas ces informations. Termine par le point à vérifier.';

/** Removes a Qwen3 reasoning block if a provider returns one despite /no_think. */
export function stripThinking(text: string) {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

async function requestReply(config: NonNullable<ReturnType<typeof qwenTutorConfig>>, system: string, prompt: string, authoring: boolean, fetcher: typeof fetch, signal: AbortSignal) {
  if (config.provider === 'hf-router') {
    const response = await fetcher(config.url, {
      method: 'POST', redirect: 'error', signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.key}` },
      // /no_think disables hybrid Qwen3 reasoning: faster, cheaper, and nothing hidden is read aloud.
      body: JSON.stringify({ model: config.model, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt + (hybridThinkingModel(config.model) ? '\n/no_think' : '') }], max_tokens: authoring ? 900 : 700, temperature: authoring ? 0.2 : TUTOR_TEMPERATURE, top_p: 0.9, stream: false }),
    });
    if (!response.ok) throw new Error(`QWEN_HTTP_${response.status}`);
    const data = await response.json();
    const choice = data?.choices?.[0];
    const content = typeof choice?.message?.content === 'string' ? stripThinking(choice.message.content) : '';
    if (!content || content.length > 12000) throw new Error('QWEN_INVALID_RESPONSE');
    if (choice.finish_reason === 'length') throw new Error('QWEN_INCOMPLETE_RESPONSE');
    return content;
  }
  const request: RequestInit = { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${config.key}` }, body: JSON.stringify({ system, prompt }), signal, redirect: 'error' };
  const response = 'provider' in config && config.provider === 'huggingface'
    ? await huggingFaceVideoRequest(new URL(config.url), config.key, '/chat', request, fetcher)
    : await fetcher(config.url, request);
  if (!response.ok) throw new Error(`QWEN_HTTP_${response.status}`);
  const data = await response.json();
  if (typeof data.reply !== 'string' || !data.reply.trim() || data.reply.length > 12000 || data.model !== 'academia-tuteur') throw new Error('QWEN_INVALID_RESPONSE');
  return data.reply.trim();
}

// Credentials stay server-side; the browser never receives a model key.
export async function generateQwenTutor(prompt: string, options: { stage?: LearningStage; language?: TutorLanguage; authoring?: boolean; env?: NodeJS.ProcessEnv; fetcher?: typeof fetch } = {}) {
  const config = qwenTutorConfig(options.env);
  if (!config) throw new Error('QWEN_NOT_CONFIGURED');
  // One deadline covers the answer and its revision, so the request fits the serverless time limit.
  const deadline=AbortSignal.timeout(45000);
  for (let attempt=0;attempt<2;attempt++) {
    const system = options.authoring ? AUTHORING_SYSTEM : TUTOR_RESPONSE_POLICY + '\n' + learnerLevelGuidance(options.stage || 'Initiation') + (tutorPlainLanguagePolicy(options.language) ? '\n' + tutorPlainLanguagePolicy(options.language) : '') + (attempt ? '\n' + EXPLANATION_REVISION_POLICY : '');
    const reply = await requestReply(config, system, attempt ? prompt + REVISION_REQUEST : prompt, !!options.authoring, options.fetcher || fetch, deadline);
    if (!options.authoring && explanationReview(prompt,reply)) {
      if (attempt===0) continue;
      throw new Error('QWEN_INVALID_EXPLANATION');
    }
    return reply.normalize('NFC');
  }
  throw new Error('QWEN_INVALID_EXPLANATION');
}

export const generateQwenAuthor: typeof generateQwenTutor = (prompt,options={}) => generateQwenTutor(prompt,{...options,authoring:true});
