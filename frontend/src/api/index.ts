import { httpApi } from './httpApi'
import { mockApi } from './mockApi'
import type { Api } from './types'

// The real backend is used when VITE_API_URL is set. The in-memory mock stays available for
// the UI states that are hard to reach otherwise: open the app with `?scenario=...`
// (see mockApi.ts), or leave VITE_API_URL unset to run without a backend.
const useMock = !import.meta.env.VITE_API_URL || new URLSearchParams(window.location.search).has('scenario')

export const api: Api = useMock ? mockApi : httpApi
