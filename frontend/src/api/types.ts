import type { BoardSettings } from '../domain/boardSettings'
import type { Application, ApplicationDraft } from '../domain/types'

export class ApiError extends Error {
  /** HTTP status, or 0 when the server could not be reached. */
  status: number

  constructor(message: string, status = 0) {
    super(message)
    this.status = status
  }
}

/**
 * The contract the UI depends on. `attempt` is 1 for the first request and grows with each
 * user-triggered retry; only the mock uses it, to simulate a failure that a retry fixes.
 */
export interface Api {
  list(attempt?: number): Promise<Application[]>
  create(draft: ApplicationDraft, attempt?: number): Promise<Application>
  update(id: string, patch: Partial<ApplicationDraft>, attempt?: number): Promise<Application>
  archive(id: string, attempt?: number): Promise<Application>
  remove(id: string, attempt?: number): Promise<void>
  /** The defaults when nothing was saved yet. */
  getSettings(): Promise<BoardSettings>
  saveSettings(settings: BoardSettings, attempt?: number): Promise<BoardSettings>
}
