// The platform's consent error must reach the front end untouched, so the user is asked to allow access.
export const NEEDS_AUTHENTICATION_ERR = 'NEEDS_AUTHENTICATION_ERR';

export function isNeedsAuthentication(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { name?: unknown }).name === NEEDS_AUTHENTICATION_ERR;
}
