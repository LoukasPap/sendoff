/**
 * Whether the visitor is signed in. Guests use localStorage, signed-in users use the backend.
 *
 * Placeholder until Cognito sign-in exists: the dev user id from `.env` counts as signed in,
 * which keeps the existing "run against the backend" setup working.
 */
export function isSignedIn(): boolean {
  return Boolean(import.meta.env.VITE_DEV_USER_ID)
}
