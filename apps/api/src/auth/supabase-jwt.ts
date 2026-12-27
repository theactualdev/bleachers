import { Logger } from '@nestjs/common';
import {
  createRemoteJWKSet,
  customFetch,
  errors,
  type FetchImplementation,
  jwksCache,
  type JWKSCacheInput,
  type JWTPayload,
  type JWTVerifyGetKey,
  jwtVerify,
} from 'jose';

export interface VerifiedUser {
  id: string;
  email: string | null;
  name: string | null;
  image: string | null;
}

export interface JwtVerifier {
  verify(token: string): Promise<VerifiedUser>;
}

interface SupabaseClaims extends JWTPayload {
  email?: string;
  user_metadata?: { name?: string; full_name?: string; avatar_url?: string };
}

function mapPayload(payload: SupabaseClaims): VerifiedUser {
  const meta = payload.user_metadata ?? {};
  return {
    id: String(payload.sub),
    email: payload.email ?? null,
    name: meta.name ?? meta.full_name ?? null,
    image: meta.avatar_url ?? null,
  };
}

/** The token couldn't be checked, because Supabase's keys couldn't be downloaded. It may be fine. */
export class KeysUnavailableError extends Error {
  constructor(reason: string, options?: ErrorOptions) {
    super(`Couldn't download Supabase's signing keys: ${reason}`, options);
    this.name = 'KeysUnavailableError';
  }
}

const RENEW_AFTER_MS = 10 * 60_000;
const RETRY_AFTER_MS = 30_000;
/**
 * The longest to trust keys that can't be renewed. Access tokens last an hour, and while Supabase
 * is down nobody can get a new one, so trusting them for longer would only help a withdrawn key.
 */
const TRUST_FOR_MS = 60 * 60_000;
/** The longest to wait for a download, from asking for it to the end of the answer. */
const GIVE_UP_AFTER_MS = 5_000;

/**
 * Downloads the keys, and stops waiting when the time is up whether or not the download has stopped.
 * jose's own limit only asks it to stop. One that didn't was left for every later signed-in request
 * to wait on, and none of them got an answer until the server was restarted.
 */
const downloadKeys: FetchImplementation = async (url, options) => {
  let timer: NodeJS.Timeout | undefined;
  const timeUp = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new DOMException('The download took too long', 'TimeoutError')),
      GIVE_UP_AFTER_MS,
    );
  });
  const download = async () => {
    const response = await fetch(url, options);
    // Read here, so that an answer that starts and never finishes is under the limit as well.
    return new Response(await response.text(), { status: response.status });
  };
  try {
    return await Promise.race([download(), timeUp]);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Supabase's public signing keys, downloaded on first use. They're renewed in the background, so a
 * slow or failed download doesn't hold up, or refuse, someone whose sign-in is fine.
 */
function supabaseKeys(url: URL): JWTVerifyGetKey {
  const logger = new Logger('SupabaseKeys');
  // jose stamps this with the time of each successful download.
  const cache: JWKSCacheInput = {};
  const keys = createRemoteJWKSet(url, {
    cacheMaxAge: TRUST_FOR_MS,
    timeoutDuration: GIVE_UP_AFTER_MS,
    [customFetch]: downloadKeys,
    [jwksCache]: cache,
  });
  let retryAt = 0;

  function renewIfDue() {
    // No keys yet, or too old to trust: the lookup below waits for a download of its own.
    if (cache.uat === undefined || !keys.fresh) return;
    const now = Date.now();
    if (now < cache.uat + RENEW_AFTER_MS || now < retryAt) return;
    retryAt = now + RETRY_AFTER_MS;
    keys.reload().catch((error: Error) => {
      logger.warn(`Couldn't renew the keys, still using the last ones: ${error.message}`);
    });
  }

  return async (header, token) => {
    renewIfDue();
    try {
      return await keys(header, token);
    } catch (error) {
      // These are about the token: it names a key or an algorithm that Supabase doesn't have.
      if (
        error instanceof errors.JWKSNoMatchingKey ||
        error instanceof errors.JWKSMultipleMatchingKeys ||
        error instanceof errors.JOSENotSupported
      ) {
        throw error;
      }
      const unavailable = new KeysUnavailableError((error as Error).message, { cause: error });
      logger.warn(unavailable.message);
      throw unavailable;
    }
  };
}

/**
 * Verifies Supabase access tokens locally against the project's JWKS (asymmetric
 * signing keys). Throws `KeysUnavailableError` when the token couldn't be checked,
 * and any other error when it's no good. Tests inject a local key set via `keyResolver`.
 */
export function createSupabaseJwtVerifier(opts: {
  jwksUrl: string;
  issuer: string;
  audience?: string;
  keyResolver?: JWTVerifyGetKey;
}): JwtVerifier {
  const jwks = opts.keyResolver ?? supabaseKeys(new URL(opts.jwksUrl));
  return {
    async verify(token: string): Promise<VerifiedUser> {
      const { payload } = await jwtVerify(token, jwks, {
        issuer: opts.issuer,
        audience: opts.audience ?? 'authenticated',
      });
      return mapPayload(payload as SupabaseClaims);
    },
  };
}
