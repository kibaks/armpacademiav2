import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildInitiationModules } from '../src/data/initiationCurriculum';
import { publishedInitiationVideo } from '../src/utils/publishedInitiationVideos';
import knowledge from '../shared/initiationKnowledge.json';

test('the introductory lesson and video source use the contract wording, with obsolete video excluded', () => {
  const course = buildInitiationModules([''])[0];
  const lesson = course.lessons[0];
  assert.equal(lesson.title, 'Un contrat conclu entre deux parties');
  assert.match(lesson.content, /contrat écrit conclu entre deux parties/);
  assert.match(lesson.content, /autorité contractante/);
  assert.ok(!lesson.content.includes('Un achat au service des citoyens'));
  assert.equal(knowledge[0].lessons[0].title, lesson.title);
  assert.equal(knowledge[0].lessons[0].content, lesson.content);
  assert.equal(publishedInitiationVideo(course.id, 0, lesson.content), undefined);
  assert.ok(publishedInitiationVideo(course.id, 1, course.lessons[1].content));
});
