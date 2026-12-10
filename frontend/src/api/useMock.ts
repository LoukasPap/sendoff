/**
 * Whether `?scenario=...` asked for the in-memory mock (see mockApi.ts). Only the dev server
 * honours it: a production build always has `false` here, so the live site ignores the switch.
 */
export const useMock = import.meta.env.DEV && new URLSearchParams(window.location.search).has('scenario')
