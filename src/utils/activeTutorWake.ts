/** Refresh engine activity only after verified human activity; never run a timer. */
export const ACTIVE_TUTOR_WAKE_MS = 5 * 60_000;
export function createActiveTutorWake(now: () => number = Date.now) {
  // Login startup already wakes the engine. Do not duplicate that request.
  let next = now() + ACTIVE_TUTOR_WAKE_MS;
  let pending = false;
  return async (request: () => Promise<unknown>) => {
    if (pending || now() < next) return;
    next = now() + ACTIVE_TUTOR_WAKE_MS;
    pending = true;
    try { await request(); } catch { /* Activity/session handling remains independent. */ }
    finally { pending = false; }
  };
}
