interface AuthErrorLike {
  name?: string;
  message?: string;
  status?: number;
}

/**
 * What to tell someone when signing in fails.
 *
 * supabase-js puts the text "{}" in the message of any 5xx, whatever the server said, so those get
 * `ours`: a sentence owning up to a fault on our side. Its other messages are written for people
 * ("you can only request this after 21 seconds") and pass through.
 */
export function readableAuthError(error: AuthErrorLike, ours: string): string {
  if (error.name === 'AuthRetryableFetchError' && !error.status) {
    return 'Couldn’t reach Bleachers. Check your signal and try again.';
  }
  const message = error.message?.trim();
  if ((error.status ?? 0) >= 500 || !message || message === '{}') return ours;
  return message;
}
