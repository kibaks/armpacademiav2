import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildCourseCatalog} from '../shared/courseCatalog';
import {stripAssessmentAnswers,splitAssessmentAnswers,mergeAssessmentAnswers} from '../shared/publicCourseCatalog';
import {stripThinking,qwenTutorConfig,generateQwenTutor} from '../backend/qwenTutor';

test('public catalog keeps questions and options but never the answers',()=>{
 for (const course of buildCourseCatalog().map(stripAssessmentAnswers)) for (const q of course.quiz) {
  assert.equal('correctIndex' in q,false);assert.equal('explanation' in q,false);assert.ok(q.question && q.options.length);
 }
});
test('split then merge restores a gradable assessment',()=>{
 const course=buildCourseCatalog()[0];const {course:pub,answerKey}=splitAssessmentAnswers(course);
 assert.deepEqual(mergeAssessmentAnswers(pub,answerKey).quiz,course.quiz.map(q=>({question:q.question,options:q.options,correctIndex:q.correctIndex,explanation:q.explanation})));
});
test('Inference Providers configuration requires a server token and a Qwen model',()=>{
 assert.equal(qwenTutorConfig({TUTOR_LLM_PROVIDER:'hf-router'} as any),null);
 assert.equal(qwenTutorConfig({TUTOR_LLM_PROVIDER:'hf-router',HF_TOKEN:'hf_x',TUTOR_LLM_MODEL:'meta/llama'} as any),null);
 const config:any=qwenTutorConfig({TUTOR_LLM_PROVIDER:'hf-router',HF_TOKEN:'hf_x'} as any);
 assert.equal(config.model,'Qwen/Qwen3-235B-A22B-Instruct-2507');assert.equal(config.url,'https://router.huggingface.co/v1/chat/completions');
});
test('router replies drop reasoning blocks and request /no_think',async()=>{
 assert.equal(stripThinking('<think>raisonnement</think>\nRéponse.'),'Réponse.');
 let sent:any;
 const fetcher=(async(_url:string,init:any)=>{sent=JSON.parse(init.body);return Response.json({choices:[{message:{content:'<think></think>Bonjour, voici la réponse.'},finish_reason:'stop'}]});}) as any;
 const reply=await generateQwenTutor('Données : {"question":"Bonjour"}',{env:{TUTOR_LLM_PROVIDER:'hf-router',HF_TOKEN:'hf_x',TUTOR_LLM_MODEL:'Qwen/Qwen3-14B'} as any,fetcher});
 assert.equal(reply,'Bonjour, voici la réponse.');assert.equal(sent.model,'Qwen/Qwen3-14B');assert.match(sent.messages[1].content,/\/no_think$/);
 // The default instruction model never reasons: no /no_think tag, and answers vary a little more.
 await generateQwenTutor('Données : {"question":"Bonjour"}',{env:{TUTOR_LLM_PROVIDER:'hf-router',HF_TOKEN:'hf_x'} as any,fetcher});
 assert.equal(sent.model,'Qwen/Qwen3-235B-A22B-Instruct-2507');assert.doesNotMatch(sent.messages[1].content,/no_think/);assert.equal(sent.temperature,0.55);
 const cut=(async()=>Response.json({choices:[{message:{content:'Début'},finish_reason:'length'}]})) as any;
 await assert.rejects(generateQwenTutor('x',{env:{TUTOR_LLM_PROVIDER:'hf-router',HF_TOKEN:'hf_x'} as any,fetcher:cut}),/QWEN_INCOMPLETE_RESPONSE/);
});
