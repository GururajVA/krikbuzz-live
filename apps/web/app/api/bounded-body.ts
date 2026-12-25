export async function readBoundedBody(request: Request, limit = 32 * 1024) {
  const body = new Uint8Array(limit);
  const reader = request.body?.getReader();
  let bytes = 0;
  if (!reader) return body.subarray(0, bytes);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return body.subarray(0, bytes);
      if (bytes + value.length > limit) {
        await reader.cancel();
        return null;
      }
      body.set(value, bytes);
      bytes += value.length;
    }
  } finally {
    reader.releaseLock();
  }
}
