import { sign } from 'node:crypto';
import { parseServiceJwtPrivateKey } from '../config/service-jwt-key.js';

export interface ServiceIdentity {
  workspace_id: string;
  user_id: string;
  trace_id: string;
}

export function signServiceToken(
  privatePem: string,
  identity: ServiceIdentity,
): string {
  const { key, algorithm } = parseServiceJwtPrivateKey(privatePem);
  const iat = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({ alg: algorithm, typ: 'JWT' }),
  ).toString('base64url');
  const body = Buffer.from(
    JSON.stringify({ ...identity, aud: 'busmora-ai', iat, exp: iat + 60 }),
  ).toString('base64url');
  const signingInput = `${header}.${body}`;
  const signature = sign(
    algorithm === 'EdDSA' ? null : 'RSA-SHA256',
    Buffer.from(signingInput),
    key,
  ).toString('base64url');
  return `${signingInput}.${signature}`;
}

export async function postInternalAiJson<TResponse>(options: {
  baseUrl: string;
  path: string;
  privatePem: string;
  identity: ServiceIdentity;
  body: unknown;
  parseResponse: (input: unknown) => TResponse;
  timeoutMs?: number;
}): Promise<TResponse> {
  const response = await fetch(new URL(options.path, options.baseUrl), {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(options.timeoutMs ?? 1500),
    headers: {
      Authorization: `Bearer ${signServiceToken(options.privatePem, options.identity)}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(options.body),
  });
  if (!response.ok) {
    throw new Error(`Internal AI call failed with status ${response.status}`);
  }
  const result: unknown = await response.json();
  return options.parseResponse(result);
}
