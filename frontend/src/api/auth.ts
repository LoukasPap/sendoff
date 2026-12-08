// Sign-in with Cognito's hosted page: authorization code flow with PKCE.
// There is no client secret, so the one-time code is only worth something to whoever holds
// the random `verifier` generated here before the redirect.

const domain = import.meta.env.VITE_COGNITO_DOMAIN as string | undefined
const clientId = import.meta.env.VITE_COGNITO_CLIENT_ID as string | undefined

const TOKENS_KEY = 'sendoff.tokens'
const LOGIN_KEY = 'sendoff.login'
const CALLBACK_PATH = '/auth/callback'
// Refresh a little early so a request never leaves with a token that expires on the way.
const REFRESH_MARGIN_MS = 60_000

interface Tokens {
  accessToken: string
  idToken: string
  refreshToken: string
  expiresAt: number
}

/** Whether this build knows where to sign in. Without it the app is guest-only. */
export const authConfigured = Boolean(domain && clientId)

const redirectUri = () => window.location.origin + CALLBACK_PATH

function readTokens(): Tokens | null {
  try {
    const raw = localStorage.getItem(TOKENS_KEY)
    return raw ? (JSON.parse(raw) as Tokens) : null
  } catch {
    return null
  }
}

function writeTokens(tokens: Tokens | null): void {
  try {
    if (tokens) localStorage.setItem(TOKENS_KEY, JSON.stringify(tokens))
    else localStorage.removeItem(TOKENS_KEY)
  } catch {
    // Storage blocked: the visitor stays a guest.
  }
}

export function hasTokens(): boolean {
  return readTokens() !== null
}

export interface CurrentUser {
  email: string
  name?: string
  /** URL of the Google profile photo. */
  picture?: string
}

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined)

/** The claims of the signed-in user's id token, unverified. Null for a guest. */
function idClaims(): Record<string, unknown> | null {
  const tokens = readTokens()
  if (!tokens) return null
  try {
    const encoded = tokens.idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    // atob gives one character per byte, so decode as UTF-8 to keep accented names intact.
    const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0))
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return null
  }
}

/** A stable id of the signed-in user, to keep their things apart in this browser. */
export function currentUserId(): string | null {
  return text(idClaims()?.sub) ?? null
}

/** Who is signed in, for display only (the backend verifies the token, this does not). */
export function currentUser(): CurrentUser | null {
  const claims = idClaims()
  const email = text(claims?.email)
  return claims && email ? { email, name: text(claims.name), picture: text(claims.picture) } : null
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

function randomString(): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)))
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

/** Sends the browser to Cognito's sign-in page. */
export async function signIn(): Promise<void> {
  if (!authConfigured) return
  // Browsers only allow a popup straight from the click, so open it before any await.
  // Blocked popups return null, and then the whole page goes to Google instead.
  const popup = window.open('about:blank', 'sendoff-signin', 'popup,width=500,height=650')

  const verifier = randomString()
  const state = randomString()
  // localStorage, not sessionStorage: Google's pages can cut the popup off from this window,
  // and the popup still has to find this when it comes back.
  localStorage.setItem(LOGIN_KEY, JSON.stringify({ verifier, state, popup: popup !== null }))

  const params = new URLSearchParams({
    client_id: clientId!,
    response_type: 'code',
    scope: 'openid email profile',
    redirect_uri: redirectUri(),
    // Skips Cognito's own page (username and password) and goes straight to Google.
    identity_provider: 'Google',
    state,
    code_challenge: base64Url(await sha256(verifier)),
    code_challenge_method: 'S256',
  })
  const url = `https://${domain}/oauth2/authorize?${params}`
  if (popup) popup.location.href = url
  else window.location.assign(url)
}

// A sign-in finished in the popup. The app reads who is signed in once per page load, so reload.
// `oldValue === null` means tokens appeared; a refresh in another tab replaces existing ones.
window.addEventListener('storage', (event) => {
  if (event.key === TOKENS_KEY && event.oldValue === null && event.newValue) window.location.reload()
})

async function requestTokens(body: Record<string, string>): Promise<Response> {
  return fetch(`https://${domain}/oauth2/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId!, ...body }),
  })
}

function toTokens(data: any, previous?: Tokens): Tokens {
  return {
    accessToken: data.access_token,
    idToken: data.id_token,
    // A refresh response carries no new refresh token: keep the old one.
    refreshToken: data.refresh_token ?? previous!.refreshToken,
    expiresAt: Date.now() + data.expires_in * 1000,
  }
}

/**
 * Runs once at startup. When the URL is the sign-in callback, trades the code for tokens.
 * Any failure leaves the visitor a guest, with the failure logged.
 *
 * Returns true when this window is the sign-in popup: it has nothing to show but a closing
 * message, so the app must not render in it. Otherwise the page moves to `/` and the app renders.
 */
export async function completeSignIn(): Promise<boolean> {
  if (window.location.pathname !== CALLBACK_PATH) return false

  const params = new URLSearchParams(window.location.search)
  const saved = localStorage.getItem(LOGIN_KEY)
  localStorage.removeItem(LOGIN_KEY)
  const login = saved ? (JSON.parse(saved) as { verifier: string; state: string; popup: boolean }) : null
  // Back to a clean URL first, so a reload does not try to reuse the one-time code.
  window.history.replaceState(null, '', '/')

  let signedIn = false
  try {
    if (params.get('error')) throw new Error(params.get('error_description') ?? params.get('error')!)
    const code = params.get('code')
    if (!login || !code || params.get('state') !== login.state) throw new Error('Unexpected sign-in response.')

    const response = await requestTokens({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri(),
      code_verifier: login.verifier,
    })
    if (!response.ok) throw new Error(`Token request failed (${response.status}).`)
    const tokens = toTokens(await response.json())
    // Signing in again over an expired session: clear first, so the main window sees tokens appear.
    writeTokens(null)
    writeTokens(tokens)
    signedIn = true
  } catch (err) {
    console.error('Sign-in failed', err)
  }

  if (!login?.popup) return false
  // Writing the tokens made the main window reload. This one only needs to go away.
  document.body.textContent = signedIn
    ? 'Signed in. You can close this window.'
    : 'Sign-in failed. You can close this window.'
  window.close()
  return true
}

let refreshing: Promise<Tokens | null> | null = null

async function refresh(tokens: Tokens): Promise<Tokens | null> {
  try {
    const response = await requestTokens({ grant_type: 'refresh_token', refresh_token: tokens.refreshToken })
    // Refused means the refresh token is no longer valid: the session is over.
    if (response.status === 400 || response.status === 401) {
      writeTokens(null)
      return null
    }
    if (!response.ok) return tokens
    const fresh = toTokens(await response.json(), tokens)
    writeTokens(fresh)
    return fresh
  } catch {
    // Offline: keep what we have and let the request fail on its own.
    return tokens
  }
}

/** The access token to send to the API, refreshed when it is about to expire. Null for a guest. */
export async function getAccessToken(): Promise<string | null> {
  const tokens = readTokens()
  if (!tokens) return null
  if (tokens.expiresAt - Date.now() > REFRESH_MARGIN_MS) return tokens.accessToken
  // Concurrent requests share one refresh.
  refreshing ??= refresh(tokens).finally(() => {
    refreshing = null
  })
  return (await refreshing)?.accessToken ?? null
}

/** Forgets the tokens and ends the Cognito session too, then returns to the app as a guest. */
export function signOut(): void {
  writeTokens(null)
  if (!authConfigured) return window.location.reload()
  const params = new URLSearchParams({ client_id: clientId!, logout_uri: window.location.origin + '/' })
  window.location.assign(`https://${domain}/logout?${params}`)
}
