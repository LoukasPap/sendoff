# Status history

An application's status is an ordered history of steps, oldest first, instead of a single value.
The backend (`backend/src/status-history.ts`) stores and validates it. This page is the contract
for the UI.

## Shape

```ts
type Status = 'Applied' | 'Interview' | 'Offer' | 'Negotiation' | 'Rejected' | 'Accepted'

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
- The "Date applied" field is `statusHistory[0].date`. The UI changes it only through the
  status history.

## Rules the server enforces (400 otherwise)

1. The first step is Applied, and no other step is.
2. Accepted and Rejected only as the last step.
3. Accepted and Negotiation need an Offer somewhere before them.
4. After the first Offer, only Offer, Negotiation and Accepted. No Interview or Rejected once
   there is an offer.
5. An Offer can't come straight after another Offer: a revised offer follows a Negotiation
   step (Offer → Negotiation → Offer → Accepted). A Negotiation can't come straight after
   another Negotiation either.
6. At most 20 steps. Repeats are allowed (two Interviews, for example).
7. Dates are `YYYY-MM-DD` or `null`. Dates out of order are **allowed**.
8. Step ids are unique.

## UI rules

Figma: https://www.figma.com/design/WioRpKN28K0fmSHbt1a9KV/Application-tracker?node-id=0-1

- The Applied step is always there and can't be deleted.
- Any other step can be deleted, unless that breaks a rule (the only Offer before an Accepted
  or a Negotiation, say): disabled, with a hover reason.
- Steps can be inserted after any step, not only at the end. No reordering.
- No plus button after an Accepted or Rejected step. Inserting before one is fine.
- The status picker leaves out what can't go there: Applied, Accepted and Rejected away from
  the end, and anything but Offer, Negotiation and Accepted once an Offer comes
  before. What is left but would break a rule (Accepted or Negotiation with no Offer before,
  an Offer right after an Offer) is disabled with a hover reason.
- A history saved under older rules still opens; a change is only blocked when it adds a new
  problem, so it can be fixed one step at a time.
- A step dated earlier than the step before it shows a yellow warning. It still saves.
- The date is optional for every step. Negotiation steps have no date field: a negotiation
  lasts a while rather than happens on a day. Switching a step to Negotiation drops its date.
- Under each connector, the days between the two steps, when both have a date and are in order.
- Before the last plus button, the days from the last step to today, when that step has a date
  before today.
- The "Date applied" column is read-only. Clicking it shows a note with a button that opens
  the status history with the Applied step ready to edit. A new application still picks its
  date applied in the draft row.
- The current status (badges, filters, sorting) is the last step.
## Retired statuses

Waiting was dropped: every step is followed by waiting, and the days shown under the connectors
say how long. The API no longer accepts it. Saved steps with Waiting are left out when read
(`dropRetired`, in the backend and the frontend stores); an Offer then left straight before
another Offer goes too, keeping the later one. The next history write saves the result.

## Legacy fields, to remove later

Older clients send a single `status` and `dateApplied`. The API still accepts them: a new
status is added as a step (it replaces a final last step), `Applied` resets to the first step,
and `dateApplied` sets the first step's date. Rows saved before histories are converted when
read (step ids `legacy-applied` / `legacy-status`) and rewritten on their next status write.

Once the UI sends `statusHistory` everywhere:

- the frontend stops sending `status` / `dateApplied`;
- the backend drops `legacyStatus` from `schemas.ts` and `applyLegacyStatus`;
- the guest store (`frontend/src/api/localApi.ts`) converts its saved items the same way.
