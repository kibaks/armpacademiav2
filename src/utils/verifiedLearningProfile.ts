import type { UserProfile } from '../types';
import type { LearningStage } from '../../shared/learnerProgression';

export function verifiedLearningProfile(profile: UserProfile, result: { uid: string; stage: LearningStage; placementScore: number | null } | null): UserProfile {
  const verified = result?.uid === profile.id ? result : null;
  const scored = { ...profile, placementScore: verified?.placementScore ?? undefined };
  // Administrative privileges do not constitute an assessment result.
  if (['super_admin', 'dfat_admin', 'formateur'].includes(profile.role)) return scored;
  const stage = verified?.stage ?? 'Initiation';
  return { ...scored, niveauValidation: stage,
    level: stage === 'Initiation' ? 'Débutant' : stage === 'Approfondi' ? 'Intermédiaire' : 'Avancé',
    levelKey: stage === 'Initiation' ? 'debutant' : stage === 'Approfondi' ? 'intermediaire' : 'avance' };
}
