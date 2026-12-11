import type { CourseModule } from '../src/types';

/** Final assessments are graded by the server; browsers receive questions only. */
export function stripAssessmentAnswers<T extends Partial<CourseModule>>(course: T): T {
  if (!Array.isArray(course.quiz)) return course;
  return { ...course, quiz: course.quiz.map(({ question, options }) => ({ question, options })) as CourseModule['quiz'] };
}

export type AnswerKey = { correctIndex: number; explanation: string }[];

/** Splits a course into its public document and the private answer key kept server-side. */
export function splitAssessmentAnswers<T extends Partial<CourseModule>>(course: T): { course: T; answerKey: AnswerKey } {
  const answerKey = (Array.isArray(course.quiz) ? course.quiz : []).map(q => ({
    correctIndex: Number.isInteger(q.correctIndex) ? q.correctIndex : -1,
    explanation: typeof q.explanation === 'string' ? q.explanation : '',
  }));
  return { course: stripAssessmentAnswers(course), answerKey };
}

/** Rebuilds a gradable quiz from public questions and a private answer key. */
export function mergeAssessmentAnswers<T extends Partial<CourseModule>>(course: T, answerKey?: AnswerKey | null): T {
  if (!Array.isArray(course.quiz) || !Array.isArray(answerKey) || !answerKey.length) return course;
  return { ...course, quiz: course.quiz.map((q, i) => ({ ...q, ...(answerKey[i] || {}) })) as CourseModule['quiz'] };
}
