import { hasTokens } from './auth'

/**
 * Whether the visitor is signed in. Guests use localStorage, signed-in users use the backend.
 *
 * The dev user id from `.env` also counts, for running against a backend with AUTH_MODE=dev.
 */
export function isSignedIn(): boolean {
  return hasTokens() || Boolean(import.meta.env.VITE_DEV_USER_ID)
}
