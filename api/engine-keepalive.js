import { handleSchedule } from '@vercel/schedules';

// Keeps the tutor's GPU Space awake during office hours (schedule in vercel.json),
// so learners don't wait 8 to 13 minutes for a cold start. Private: only Vercel's
// scheduler can invoke this function. Outside those hours the Space sleeps as before.
const SPACE_HEALTH = 'https://kibaks-academia-engine-build.hf.space/health';

export async function keepEngineAwake({ env = process.env, request = fetch, now = Date.now(), scheduledAt = new Date(now) } = {}) {
  // After an outage, stale occurrences are delivered together: one visit is enough.
  if (now - scheduledAt.getTime() > 20 * 60_000) return 'skipped-stale';
  if (env.MUSETALK_PROVIDER !== 'huggingface' || !env.HF_MUSETALK_TOKEN) return 'skipped-unconfigured';
  try {
    const response = await request(SPACE_HEALTH, {
      headers: { authorization: `Bearer ${env.HF_MUSETALK_TOKEN}` },
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    // 503 means the Space is starting: the visit itself triggered the wake-up.
    return response.ok ? 'awake' : `waking-${response.status}`;
  } catch {
    return 'waking-unreachable';
  }
}

export const POST = handleSchedule(async metadata => {
  const result = await keepEngineAwake({ scheduledAt: metadata.scheduledAt });
  console.log('[Engine keepalive]', { result, executionId: metadata.executionId });
});
