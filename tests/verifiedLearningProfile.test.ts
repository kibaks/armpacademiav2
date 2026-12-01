import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifiedLearningProfile } from '../src/utils/verifiedLearningProfile';
import type { UserProfile } from '../src/types';

test('every role uses its own verified assessment, never an inherited demonstration score', () => {
  for (const role of ['super_admin', 'dfat_admin', 'formateur', 'cgpmp_member'] as const) {
    const profile = { id: 'me', role, placementScore: 78, level: 'Non évalué' } as UserProfile;
    assert.equal(verifiedLearningProfile(profile, null).placementScore, undefined);
    assert.equal(verifiedLearningProfile(profile, { uid: 'other', stage: 'Approfondi', placementScore: 91 }).placementScore, undefined);
    assert.equal(verifiedLearningProfile(profile, { uid: 'me', stage: 'Initiation', placementScore: null }).placementScore, undefined);
    assert.equal(verifiedLearningProfile(profile, { uid: 'me', stage: 'Initiation', placementScore: 0 }).placementScore, 0);
    assert.equal(verifiedLearningProfile(profile, { uid: 'me', stage: 'Approfondi', placementScore: 92 }).placementScore, 92);
    assert.equal(profile.placementScore, 78);
  }
});
test('verified scores preserve the administrator role and privileges', () => {
  const profile = { id: 'me', role: 'super_admin', level: 'Non évalué' } as UserProfile;
  const result = verifiedLearningProfile(profile, { uid: 'me', stage: 'Approfondi', placementScore: 83 });
  assert.equal(result.role, 'super_admin');
  assert.equal(result.level, profile.level);
  assert.equal(result.placementScore, 83);
});
