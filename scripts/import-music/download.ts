import { log } from './utils';

/** Download a remote URL into a Buffer. Returns null on failure. */
export async function downloadToBuffer(
  url: string,
  timeoutMs = 30000
): Promise<{ buffer: Buffer; contentType: string } | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);

    if (!response.ok) {
      log('storage', `HTTP ${response.status} downloading ${url}`);
      return null;
    }

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const contentType =
      response.headers.get('content-type') || 'application/octet-stream';

    return { buffer, contentType };
  } catch (err) {
    log('storage', `Download failed for ${url}: ${(err as Error).message}`);
    return null;
  }
}
