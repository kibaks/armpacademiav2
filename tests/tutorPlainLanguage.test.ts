import assert from 'node:assert/strict';
import {test} from 'node:test';
import {tutorPlainLanguagePolicy} from '../shared/tutorPlainLanguage';

test('all four national languages receive a short French source without weakening ARMP references',()=>{
 for(const language of ['ln','sw','kg','lua'] as const) {
  const policy=tutorPlainLanguagePolicy(language);
  assert.match(policy,/reste en français ici/);
  assert.match(policy,/phrases courtes/);
  assert.match(policy,/termes techniques et les sigles exacts/);
  assert.match(policy,/conditions, exceptions, noms, nombres et références/);
 }
 assert.match(tutorPlainLanguagePolicy('ln'),/Kinshasa/);
 assert.match(tutorPlainLanguagePolicy('kg'),/Bandundu/);
 assert.equal(tutorPlainLanguagePolicy('fr'),'');assert.equal(tutorPlainLanguagePolicy(), '');
});
