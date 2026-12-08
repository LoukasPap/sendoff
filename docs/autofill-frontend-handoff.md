# Handoff: autofill in the frontend

This is step 5 of autofill, the frontend part. The backend is done: `POST /ai/autofill` is on the `ai-autofill` branch and needs no change for this design. This note is everything the frontend session needs. The user wants a short design explained first and a yes before any code is written; they also commit only when they say so.

## What the user gets (decided)

1. A **Fill from link** button. On wide screens it sits right next to the "Add application" toolbar button in `App.tsx`. On mobile, the floating add button (the FAB in `App.tsx`) now opens two choices, **Add manually** (today's form) and **Fill from link**.
2. Pressing it opens a **popover above the button with two tabs**: **Paste URL** and **Paste Description**. They paste, press the button to start, and the popover closes.
3. An **autofill row** appears at the top of the applications list and shows that it's being processed. Several can be in flight and waiting at once (see the queue).
4. When it's done, the row stays **unsaved**, with a **Needs review** indicator. Nothing is stored in the database yet. The user opens it, checks the filled form, and presses Save; only then is the application created. **Several unsaved rows can exist at once.**
5. When the link can't be read, the row says why and asks for the job's description, which they paste for that same row.
6. When it fails completely, the row explains why and has an **X** to dismiss it.

Guests: autofill needs sign-in. A guest who presses Fill from link (or picks it from the FAB's choices) gets the existing sign-in popup, `signIn()` from `api/auth.ts`, instead of the popover. Call it directly in the click handler with nothing awaited before it, or the browser blocks the popup. After sign-in the page reloads (the `storage` listener in `auth.ts`); since the guest hadn't typed anything yet, nothing is lost. Signed-in is `isSignedIn()` from `api/session.ts`.

## The autofill row

Each press of the popover's button makes one row. A row's states:

| State | The row shows | Actions |
|---|---|---|
| Waiting | "Waiting…" and its place in line | X (remove from the queue) |
| Processing | A progress bar and a label (see Progress) | — |
| Needs description | The answer's `message` (e.g. "This site doesn't let other apps read its job pages.") | **Paste description**: opens the popover on the Description tab for this row; what they paste is sent with the row's link, and the row goes back to Waiting. X |
| Needs review | What was found (role, company), clearly **unsaved**, with a **Needs review** indicator | **Review**: opens the new-application form filled with the suggestion. X (discard) |
| Failed | The reason | X (dismiss) |

Which state an answer leads to:

- `paste: true` after a **link**: Needs description.
- `paste: true` after **pasted text**: Failed, with the answer's `message` (no job in the text, or the AI busy after the retries below).
- `paste: false`: Needs review.
- 5xx or the network failing: Failed, "Autofill isn't working right now. You can add the application yourself."
- 401: the session expired. Sign in again; the row can go back to Waiting.

**Review and save.** Review opens the existing new-application form (`ApplicationForm`, as a card on wide screens and in `ApplicationFormDrawer` on mobile), filled with the row's suggestion instead of empty. Fields with `sources[field] === 'ai'` get a **sparkle icon** next to them, with a tooltip on hover (and on keyboard focus and tap, for keyboard and touch users) such as "Filled by AI. Check it before saving." The icon set (`assets/icons/`, light and dark) has no sparkle yet; add one. Saving creates the application through the normal `api.create` and removes the autofill row; cancelling keeps the row as it was. A suggestion can lack the company (the form requires it); the form's own validation asks for it. Today only one new-application draft can be open at a time (`draftOpen` in `App.tsx`); reviewing a row should follow the same rule.

## Progress

The backend does **not** stream progress, and there's no need: a request is at most three steps (fetch the page, read its data, sometimes the LLM), usually 0.5–2 s, at most about 26 s. Our API Gateway HTTP API and Mangum send one answer at the end, and a real percentage isn't knowable in advance.

Show progress from time alone:

- a label: "Reading the page…", then after about 3 s "Reading with AI…";
- a bar that moves fast at first, slows down, and never reaches 100% until the answer arrives, then fills and the row changes state.

## The queue

- First in, first out, **at most 3 requests at a time**. Each row is its own `POST /ai/autofill`.
- **Busy retries.** The LLM provider's limit is shared by the whole app (on Groq's free plan, about three LLM reads a minute), so 3 at once can already make one answer busy. When an answer has `busy: true`, put the row back in line and retry after about 20 s, up to 3 times; only then show its `message` (Needs description after a link, Failed after pasted text).
- **Leaving the page.** Rows that are waiting or processing live in the tab. Warn before leaving while any are (`beforeunload`).

**Unsaved rows survive a reload (decided).** Keep the rows (their input, state and answer) in `localStorage` under the signed-in user's id, and on load put any that were waiting or processing back in line. Wrap every storage read and write in try/catch, as `localApi` does; if storage fails, the rows just live in the tab.

## The API

`POST {base}/ai/autofill` with the same `Authorization: Bearer <access token>` as the other calls (`getAccessToken()`), or `x-dev-user-id` locally, as `httpApi.ts` already does.

In production `{base}` is `VITE_API_URL`: API Gateway sends `/ai/*` to the AI service and everything else to the Node API. Locally the AI service runs separately on port 3002 (the Node API is on 3001), so the frontend needs its own base for `/ai`, e.g. a `VITE_AI_URL` that falls back to `VITE_API_URL`. CORS already allows `http://localhost:5173` locally and the app's origins in production.

Autofill is signed-in only, so it doesn't belong in the `Api` interface that switches between the backend, `localApi` and `mockApi`. A separate function next to `httpApi` (sharing its token handling) fits better.

### Request

The Paste URL tab:

```json
{ "url": "https://www.linkedin.com/jobs/view/4485092208/" }
```

The Paste Description tab, or Paste description on a row whose link failed (send the row's link too, if there is one: it gives "Found at" and the link back):

```json
{ "url": "https://www.indeed.com/viewjob?jk=…", "text": "Junior Data Analyst\nNorthwind Logistics…" }
```

At least one of the two. `url` up to 2,000 characters, `text` up to 50,000. With `text`, the link is not fetched again.

### Answer

Reading a link or text always answers **200**, also when nothing could be read:

```json
{
  "suggestion": {
    "url": "https://www.linkedin.com/jobs/view/4485092208/",
    "role": "Senior Software Engineer",
    "company": "Bally's Intralot",
    "salary": 27600,
    "salaryMax": 39600,
    "foundAt": "LinkedIn",
    "notes": "Location: Athens, Attiki, Greece\nType: Full-time\nSalary: EUR 2,300–3,300 per month (Base pay range)",
    "sources": { "role": "page", "company": "page", "salary": "page", "notes": "page" }
  },
  "message": null,
  "paste": false,
  "busy": false
}
```

- Every field can be `null`: nothing was found for it. The values always fit the form's limits.
- `salary` and `salaryMax` are whole **yearly** amounts: the low and high end of the first pay the posting states that the fields can take.
  - Yearly pay as stated; monthly pay times 12 (above: EUR 2,300–3,300 a month).
  - `salaryMax` is `null` for a single amount, and otherwise always above `salary`.
  - Only pay in **EUR or with no currency stated** fills them. Pay in USD, GBP and others, and hourly, daily or weekly pay, leave both `null` and appear in `notes` only.
  - `notes` always keeps every salary as the posting states it.
- `sources` names each filled field: `"page"` came from the site's own data, `"ai"` was read by the LLM. `sources.salary` covers both `salary` and `salaryMax`; there's no `sources.salaryMax`.
- `paste: true` means no role was found. Whatever else was found is still in `suggestion`.
- `busy: true` means no role was found because our LLM provider was at its limit, not because of the link or the text: the same request will likely work in a minute. It's only ever true together with `paste: true`. Use it for the queue's retries, never the message text.
- `message` is plain text to show as is, `null` when a role was found. The possible messages:

| Message | When |
|---|---|
| That link can’t be read. Check that it’s the job’s web address. | Not a web address, or a site that doesn't exist |
| This site doesn’t let other apps read its job pages. | Indeed, Glassdoor, … |
| That page wasn’t found. The job may have been taken down. | 404 or 410 |
| The site isn’t answering right now. | The site is down, slow or rate-limiting us |
| We couldn’t read the job details from that page. | The page was read but has no job in it |
| Autofill is busy right now. Try again in a minute. | Our LLM provider's limit (link or text) |
| We couldn’t find a job posting in that text. | Pasted text with no job in it |

Other answers: **400** `{"error": "Invalid request.", "issues": [...]}` for neither field or one too long (the popover should prevent these: `validateLink` from `domain/validation.ts` for the link); **401** not signed in or the token expired; **5xx** or a network failure, autofill itself is broken.

## Open questions for the user

- How the **Needs review** indicator and the unsaved look are drawn, on the table and on the mobile list.
- When a field's sparkle goes away: when the user edits that field, or only on save.

## Fitting in

- Read `docs/frontend-structure.md` first: the import rule and where new files go.
- The rows appear in every layout: the table (`ApplicationsTable`), the stacked cards (`StackedApplications`) and mobile (`MobileApplications`).
- Reuse what's there: `Modal`, the form's field and error styles, the `announcer` (announce when a row is ready for review or failed, for screen readers).
- The `?scenario=` mock (`api/mockApi.ts`) is how hard-to-reach UI states are shown. A fake autofill there that gives each row state would make them easy to see and check; keep it small.
- The frontend has no test runner yet; ask the user before adding one.

## Running it locally

```bash
cd ai && uv run uvicorn sendoff_ai.app:app --reload --port 3002   # AI service, AUTH_MODE=dev in ai/.env
```

The AI service needs a Groq key in `ai/.env` (`LLM_API_KEY`) for the LLM step; links read from the page work without it. Good test links: a LinkedIn job (filled from the page), an Indeed job (refused, so Needs description), any Greenhouse or Lever job.

## Not in this step

- A queue on the server that survives closing the tab (a job table, polling or a worker). The queue lives in the browser.
- Streaming progress from the backend.
- Autofill when editing an existing application.
- Capacity: the LLM runs on Groq's free plan for now; a paid provider is decided before launch.
