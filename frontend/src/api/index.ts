import { httpApi } from './httpApi'
import { localApi } from './localApi'
import { mockApi } from './mockApi'
import { isSignedIn } from './session'
import type { Api } from './types'

// `?scenario=...` always uses the in-memory mock, for the UI states that are hard to reach
// otherwise (see mockApi.ts). Otherwise a signed-in user talks to the backend and a guest
// uses this browser's localStorage. The choice is made on every call, so signing in takes
// effect without reloading.
const useMock = new URLSearchParams(window.location.search).has('scenario')

const current = (): Api => (useMock ? mockApi : isSignedIn() ? httpApi : localApi)

export const api: Api = {
  list: (...args) => current().list(...args),
  create: (...args) => current().create(...args),
  update: (...args) => current().update(...args),
  archive: (...args) => current().archive(...args),
  remove: (...args) => current().remove(...args),
  getSettings: (...args) => current().getSettings(...args),
  saveSettings: (...args) => current().saveSettings(...args),
}
