import { createPrivateKey, type KeyObject } from 'node:crypto';

export type ServiceJwtAlgorithm = 'EdDSA' | 'RS256';

export interface ParsedServiceJwtPrivateKey {
  normalizedPem: string;
  key: KeyObject;
  algorithm: ServiceJwtAlgorithm;
}

/**
 * Normalizes single-line `\n` escapes and verifies an Ed25519 or RSA PEM private key.
 *
 * Shared by startup configuration validation and the internal HTTP client signer.
 */
export function parseServiceJwtPrivateKey(
  rawPem: string,
): ParsedServiceJwtPrivateKey {
  const normalizedPem = rawPem.replaceAll('\\n', '\n').trim();
  const key = createPrivateKey(normalizedPem);
  const keyType = key.asymmetricKeyType;
  if (keyType !== 'ed25519' && keyType !== 'rsa') {
    throw new Error('Service JWT key must be Ed25519 or RSA');
  }
  return {
    normalizedPem,
    key,
    algorithm: keyType === 'ed25519' ? 'EdDSA' : 'RS256',
  };
}
