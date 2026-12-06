/**
 * Test stand-in for the Workers-only `cloudflare:node` module (aliased in
 * vitest.config.ts). Records each dispatch so tests can assert on it.
 */
export const dispatched: { port: number; url: string }[] = [];

export function handleAsNodeRequest(port: number, request: Request): Promise<Response> {
  dispatched.push({ port, url: request.url });
  return Promise.resolve(new Response(`node:${String(port)}`));
}
