// One-time migration: move final-assessment answers out of public `courses` documents
// into private `courseAnswerKeys`. Dry run by default; pass --apply to write.
//
//   FIREBASE_SERVICE_ACCOUNT_JSON='{"type":"service_account",...}' node tools/migrate-course-answer-keys.mjs
//   FIREBASE_SERVICE_ACCOUNT_JSON='...' node tools/migrate-course-answer-keys.mjs --apply
import { readFileSync } from 'node:fs';
import { initializeApp, cert, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const apply = process.argv.includes('--apply');
const config = JSON.parse(readFileSync(new URL('../firebase-applet-config.json', import.meta.url), 'utf8'));
const credential = process.env.FIREBASE_SERVICE_ACCOUNT_JSON ? cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON)) : applicationDefault();
const app = initializeApp({ credential, projectId: config.projectId });
const db = getFirestore(app, config.firestoreDatabaseId);

const snap = await db.collection('courses').get();
let moved = 0;
for (const doc of snap.docs) {
  const quiz = doc.data().quiz;
  if (!Array.isArray(quiz) || !quiz.some(q => q && ('correctIndex' in q || 'explanation' in q))) continue;
  const answers = quiz.map(q => ({ correctIndex: Number.isInteger(q?.correctIndex) ? q.correctIndex : -1, explanation: typeof q?.explanation === 'string' ? q.explanation : '' }));
  const publicQuiz = quiz.map(q => ({ question: q.question, options: q.options }));
  console.log(`${apply ? 'MIGRATE' : 'WOULD MIGRATE'} ${doc.id} (${quiz.length} questions)`);
  if (apply) {
    const batch = db.batch();
    // Write the private key first so grading never loses its answers.
    batch.set(db.collection('courseAnswerKeys').doc(doc.id), { answers, updatedAt: new Date().toISOString(), updatedBy: 'migration' });
    batch.update(doc.ref, { quiz: publicQuiz });
    await batch.commit();
  }
  moved++;
}
console.log(`${moved} course document(s) ${apply ? 'migrated' : 'to migrate (dry run, add --apply)'}.`);
