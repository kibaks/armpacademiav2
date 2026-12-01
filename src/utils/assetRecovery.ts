export function isAssetLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error || '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading (?:CSS )?chunk .*failed|Unable to preload CSS/i.test(message);
}

export function recoverAssetLoad(error: unknown, environment: { storage: Pick<Storage, 'getItem' | 'setItem'>; reload: () => void; now: number }): boolean {
  if (!isAssetLoadError(error)) return false;
  try {
    const previous = environment.storage.getItem('academia-asset-reload-at');
    if (previous !== null && environment.now - Number(previous) < 60000) return false;
    environment.storage.setItem('academia-asset-reload-at', String(environment.now));
  } catch { return false; }
  environment.reload();
  return true;
}

export function recoverBrowserAsset(error: unknown) {
  try { return recoverAssetLoad(error, { storage: window.sessionStorage, reload: () => window.location.reload(), now: Date.now() }); }
  catch { return false; }
}
