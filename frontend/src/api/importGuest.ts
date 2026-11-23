// Moves what a guest saved in this browser to their account, once they are signed in.

import { hasTokens } from './auth'
import { importApplications } from './httpApi'
import { clearGuestApplications, readGuestApplications } from './localApi'

// The server accepts this many per request (MAX_IMPORT in the backend).
const BATCH_SIZE = 100

async function run(): Promise<number> {
  const guest = readGuestApplications()
  let imported = 0
  for (let start = 0; start < guest.length; start += BATCH_SIZE) {
    imported += (await importApplications(guest.slice(start, start + BATCH_SIZE))).imported
  }
  // Only after every batch succeeded. A failure leaves the browser copy untouched, and the
  // next load tries again: the server skips whatever it already has.
  if (guest.length > 0) clearGuestApplications()
  return imported
}

/** How many applications this browser holds from before signing in. */
export function guestApplicationCount(): number {
  try {
    return readGuestApplications().length
  } catch {
    // Unreadable: leave it alone rather than offer to import or discard something unknown.
    return 0
  }
}

/** Throws the browser's applications away, for when the user chose not to bring them along. */
export const discardGuestApplications = clearGuestApplications

let inFlight: Promise<number> | null = null

/**
 * Imports the browser's applications into the signed-in account. Resolves to how many were
 * added (0 when there was nothing to import) and rejects if the import failed.
 * Calls made while one is running share it.
 */
export function importGuestApplications(): Promise<number> {
  if (!hasTokens()) return Promise.resolve(0)
  inFlight ??= run().finally(() => {
    inFlight = null
  })
  return inFlight
}
