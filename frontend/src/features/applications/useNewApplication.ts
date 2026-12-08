import { useState } from 'react'
import { prefillFrom, type DraftPrefill } from '../../domain/autofill'
import { focusWhenReady } from '../../lib/focus'
import type { AutofillRowsActions } from './AutofillRows'
import type { useAutofill } from './useAutofill'

const ROLE = '[data-draft="role"]'

/** The one open new application form: empty, or reviewing an autofill row. */
export function useNewApplication(autofill: ReturnType<typeof useAutofill>) {
  const [draft, setDraft] = useState<{ review?: { rowId: string; prefill: DraftPrefill } } | null>(null)
  const draftOpen = draft !== null

  // An open form is never replaced: it gets the focus instead.
  function open() {
    if (!draftOpen) setDraft({})
    focusWhenReady(ROLE)
  }

  function review(rowId: string) {
    const row = autofill.rows.find((item) => item.id === rowId)
    if (!draftOpen && row) setDraft({ review: { rowId, prefill: prefillFrom(row) } })
    focusWhenReady(ROLE)
  }

  const rowActions: AutofillRowsActions = {
    rows: autofill.rows,
    reviewingId: draft?.review?.rowId,
    draftOpen,
    onReview: review,
    onPasteDescription: (rowId, anchor) => autofill.open(anchor, rowId),
    onRemove: (rowId) => {
      autofill.remove(rowId)
      focusWhenReady('[data-autofill-button]')
    },
    onSignIn: autofill.signInAgain,
  }

  return {
    draftOpen,
    prefill: draft?.review?.prefill,
    rowActions,
    open,
    cancel() {
      const rowId = draft?.review?.rowId
      setDraft(null)
      focusWhenReady(rowId ? `[data-autofill-review="${rowId}"]` : '[data-add-button]')
    },
    /** The application was saved, so a reviewed row has done its job. */
    created() {
      if (draft?.review) autofill.remove(draft.review.rowId)
      setDraft(null)
    },
  }
}
