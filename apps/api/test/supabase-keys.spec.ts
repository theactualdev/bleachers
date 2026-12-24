import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { SignJWT, exportJWK, generateKeyPair, type JWK } from 'jose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeysUnavailableError, createSupabaseJwtVerifier } from '../src/auth/supabase-jwt';

const ISSUER = 'https://ref.supabase.co/auth/v1';
const MINUTE = 60_000;

/** A signing key like Supabase's, and a way to sign someone in with it. */
async function signingKey(kid: string) {
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  const jwk: JWK = { ...(await exportJWK(publicKey)), kid, alg: 'ES256' };
  const signIn = () =>
    new SignJWT({ email: 'coach@bleachers.test' })
      .setProtectedHeader({ alg: 'ES256', kid })
      .setIssuer(ISSUER)
      .setAudience('authenticated')
      .setSubject('user-1')
      .setIssuedAt()
      // Outlasts every wait below, so only the keys can be the reason for a refusal.
      .setExpirationTime('5h')
      .sign(privateKey);
  return { jwk, signIn };
}

describe('Supabase’s signing keys', () => {
  let server: http.Server;
  let reply: 'keys' | 'error' | 'nothing';
  let published: JWK[];
  let downloads: number;
  let verify: (token: string) => Promise<unknown>;

  beforeEach(async () => {
    reply = 'keys';
    published = [];
    downloads = 0;
    server = http.createServer((_req, res) => {
      downloads++;
      if (reply === 'nothing') return;
      res.writeHead(reply === 'keys' ? 200 : 503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ keys: published }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    verify = createSupabaseJwtVerifier({
      jwksUrl: `http://127.0.0.1:${port}/`,
      issuer: ISSUER,
    }).verify;
    // Only the date is faked: the downloads and their time limit are real.
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(async () => {
    vi.useRealTimers();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

  it.each(['error', 'nothing'] as const)(
    'doesn’t blame the sign-in when the keys can’t be downloaded (server sends: %s)',
    async (failure) => {
      const key = await signingKey('k1');
      reply = failure;
      await expect(verify(await key.signIn())).rejects.toBeInstanceOf(KeysUnavailableError);
    },
  );

  it('still refuses a sign-in signed with a key Supabase doesn’t have', async () => {
    published = [(await signingKey('k1')).jwk];
    const stranger = await signingKey('not-theirs');
    const refusal = await verify(await stranger.signIn()).catch((e: unknown) => e);
    expect(refusal).toBeInstanceOf(Error);
    expect(refusal).not.toBeInstanceOf(KeysUnavailableError);
  });

  it.each(['error', 'nothing'] as const)(
    'goes on accepting sign-ins, without a wait, when a later download fails (server sends: %s)',
    async (failure) => {
      const key = await signingKey('k1');
      published = [key.jwk];
      const token = await key.signIn();
      await verify(token);

      reply = failure;
      later(11 * MINUTE);
      const started = performance.now();
      await expect(verify(token)).resolves.toMatchObject({ id: 'user-1' });
      expect(performance.now() - started).toBeLessThan(1_000);
    },
  );

  it('tries again soon after a failed download, not on every request', async () => {
    const key = await signingKey('k1');
    published = [key.jwk];
    const token = await key.signIn();
    await verify(token);

    reply = 'error';
    later(11 * MINUTE);
    await verify(token);
    await vi.waitFor(() => expect(downloads).toBe(2));
    await verify(token);
    await verify(token);
    expect(downloads).toBe(2);

    later(MINUTE);
    await verify(token);
    await vi.waitFor(() => expect(downloads).toBe(3));
  });

  it('drops a key Supabase has withdrawn once the new ones are in', async () => {
    const old = await signingKey('old');
    const current = await signingKey('current');
    published = [old.jwk];
    const oldToken = await old.signIn();
    await verify(oldToken);

    published = [current.jwk];
    later(11 * MINUTE);
    await verify(oldToken);
    await vi.waitFor(async () => {
      const refusal = await verify(oldToken).catch((e: unknown) => e);
      expect(refusal).toBeInstanceOf(Error);
      expect(refusal).not.toBeInstanceOf(KeysUnavailableError);
    });
    await expect(verify(await current.signIn())).resolves.toMatchObject({ id: 'user-1' });
  });

  it('stops trusting keys it hasn’t been able to renew for an hour', async () => {
    const key = await signingKey('k1');
    published = [key.jwk];
    const token = await key.signIn();
    await verify(token);

    reply = 'error';
    later(61 * MINUTE);
    await expect(verify(token)).rejects.toBeInstanceOf(KeysUnavailableError);
  });
});
