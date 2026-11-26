# Status history

An application's status is an ordered history of steps, oldest first, instead of a single value.
The backend (`backend/src/status-history.ts`) stores and validates it. This page is the contract
for the UI.

## Shape

```ts
type Status = 'Applied' | 'Interview' | 'Waiting' | 'Offer' | 'Rejected' | 'Accepted'

interface StatusStep {
  id: string // stable; the server makes one for a step sent without it
  status: Status
  date: string | null // YYYY-MM-DD, optional
}
```

Every application the API returns has:

| Field           | Meaning                                                    |
| --------------- | ---------------------------------------------------------- |
| `statusHistory` | `StatusStep[]`, at least one step, at most 20              |
| `status`        | derived, read-only: the last step's status                 |
| `dateApplied`   | derived, read-only: the first (Applied) step's date        |

## Writing

- **Create** (`POST /applications`): send `statusHistory`. Without it, a history of one Applied
  step is made.
- **Update** (`PATCH /applications/:id`): send the **whole** `statusHistory`; it replaces the
  stored one. Keep the ids of existing steps; leave `id` out for new steps.
- **Import** (`POST /applications/import`): each item may carry `statusHistory`.
- The "Date applied" field edits `statusHistory[0].date`.

## Rules the server enforces (400 otherwise)

1. The first step is Applied, and no other step is.
2. Accepted and Rejected only as the last step.
3. Accepted needs an Offer somewhere before it.
4. At most 20 steps. Repeats are allowed (two Interviews, for example).
5. Dates are `YYYY-MM-DD` or `null`. Dates out of order are **allowed**.
6. Step ids are unique.

## UI rules

Figma: https://www.figma.com/design/WioRpKN28K0fmSHbt1a9KV/Application-tracker?node-id=0-1

- The Applied step is always there and can't be deleted.
- Any other step can be deleted, except an Offer that a later Accepted needs (the only Offer
  before it): disabled, with a hover reason.
- Steps can be inserted after any step, not only at the end. No reordering.
- No plus button after an Accepted or Rejected step. Inserting before one is fine.
- In the status picker, Accepted is disabled with a hover reason until an Offer comes before
  the insertion point. Accepted and Rejected are only offered at the end of the history.
- A step dated earlier than the step before it shows a yellow warning. It still saves.
- The date is optional for every step.
- The current status (badges, filters, sorting) is the last step.

## Legacy fields, to remove later

Older clients send a single `status` and `dateApplied`. The API still accepts them: a new
status is added as a step (it replaces a final last step), `Applied` resets to the first step,
and `dateApplied` sets the first step's date. Rows saved before histories are converted when
read (step ids `legacy-applied` / `legacy-status`) and rewritten on their next status write.

Once the UI sends `statusHistory` everywhere:

- the frontend stops sending `status` / `dateApplied`;
- the backend drops `legacyStatus` from `schemas.ts` and `applyLegacyStatus`;
- the guest store (`frontend/src/api/localApi.ts`) converts its saved items the same way.
