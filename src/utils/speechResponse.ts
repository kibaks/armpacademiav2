/** Bound the whole voice download, including a stalled response body. */
export async function readSpeechResponse(request: (signal: AbortSignal) => Promise<Response>, timeoutMs: number) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      (async () => {
        const response = await request(controller.signal);
        const data = response.ok && response.status !== 204 ? await response.json() : null;
        return {response, data};
      })(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error('Voice download timed out'));
        }, timeoutMs);
      }),
    ]);
  } finally { clearTimeout(timer); }
}

export const terminalSpeechStatus = (status: number) => [401,403,422,429].includes(status);
