import { generateKeyPairSync, verify } from 'node:crypto';
import { signServiceToken } from './ai-http.client.js';

it.each(['ed25519', 'rsa'] as const)(
  'signs a 60-second asymmetric %s token with the required identity',
  (type) => {
    const pair =
      type === 'rsa'
        ? generateKeyPairSync('rsa', { modulusLength: 2048 })
        : generateKeyPairSync('ed25519');
    const privateKey = pair.privateKey
      .export({ type: 'pkcs8', format: 'pem' })
      .toString();
    const identity = {
      workspace_id: 'workspace',
      user_id: 'user',
      trace_id: 'trace',
    };
    const token = signServiceToken(privateKey, identity);
    const [header, body, signature] = token.split('.');
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString());
    expect(claims).toMatchObject({ ...identity, aud: 'busmora-ai' });
    expect(claims.exp - claims.iat).toBe(60);
    expect(
      verify(
        type === 'rsa' ? 'RSA-SHA256' : null,
        Buffer.from(`${header}.${body}`),
        pair.publicKey,
        Buffer.from(signature, 'base64url'),
      ),
    ).toBe(true);
    const singleLineToken = signServiceToken(
      privateKey.trim().replaceAll('\n', '\\n'),
      identity,
    );
    expect(singleLineToken.split('.')).toHaveLength(3);
  },
);
