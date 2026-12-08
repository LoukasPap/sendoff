# Handoff: "Fill from link" in the new-application form

This is step 5 of autofill, the frontend part. The backend is done: `POST /ai/autofill` is on the `ai-autofill` branch (commit `f9993a5`, not pushed). This note is everything the frontend session needs. The user wants a short design explained first and a yes before any code is written; they also commit only when they say so.

## What the user gets

1. In the **new-application form** (`features/applications/ApplicationForm.tsx`: a card on wide screens, a sheet in `ApplicationFormDrawer` on mobile), next to the job link field, a **Fill from link** button.
2. They paste the job's link and press it. The form fills role, company, salary, "Found at" and notes from the job posting, and marks the fields the AI filled so they check them before saving. Nothing is saved until they press Save, as now.
3. When the link can't be read (Indeed, Glassdoor and some others refuse apps), the form shows why and a **paste box**: they paste the job description, and the same fields fill from that.

Only the new-application form for now; editing an existing application is out of scope.

## Sign-in is required

Autofill runs on the server and needs a signed-in user. **Decided by the user:** a guest who presses Fill from link gets the sign-in popup, the existing `signIn()` from `api/auth.ts`.

Two things in `auth.ts` to know:

- `signIn()` opens the popup before its first `await`, because browsers only allow a popup straight from a click. Call it directly in the click handler, with nothing awaited before it. If the popup is blocked, the whole page goes to Google instead.
- When sign-in finishes, the main window **reloads** (the `storage` listener in `auth.ts`), so the open form and the typed link are lost. Keep the link across the reload, e.g. in `sessionStorage`, and reopen the new-application form with it filled in. Whether to also run the fill automatically after the reload is a question for the user. After sign-in, `GuestImportDialog` may also appear first if the guest had applications; the two must not fight.

Signed-in is `isSignedIn()` from `api/session.ts` (also true locally with `VITE_DEV_USER_ID`).

## The API

`POST {base}/ai/autofill` with the same `Authorization: Bearer <access token>` as the other calls (`getAccessToken()`), or `x-dev-user-id` locally, as `httpApi.ts` already does.

In production `{base}` is `VITE_API_URL`: API Gateway sends `/ai/*` to the AI service and everything else to the Node API. Locally the AI service runs separately on port 3002 (the Node API is on 3001), so the frontend needs its own base for `/ai`, e.g. a `VITE_AI_URL` that falls back to `VITE_API_URL`. CORS already allows `http://localhost:5173` locally and the app's origins in production.

Autofill is signed-in only, so it doesn't belong in the `Api` interface that switches between the backend, `localApi` and `mockApi`. A separate function next to `httpApi` (sharing its token handling) fits better.

### Request

```json
{ "url": "https://www.linkedin.com/jobs/view/4485092208/" }
```

After a failure, with the pasted text (send the link too, if there is one: it gives "Found at" and the link back):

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
    "salary": null,
    "foundAt": "LinkedIn",
    "notes": "Location: Athens, Attiki, Greece\nType: Full-time\nSalary: EUR 2,300–3,300 per month (Base pay range)",
    "sources": { "role": "page", "company": "page", "notes": "page" }
  },
  "message": null,
  "paste": false
}
```

- Every field can be `null`: nothing was found for it. `salary` is a whole yearly number; monthly or hourly pay stays in `notes` and `salary` is `null`. The values always fit the form's limits.
- `sources` names each filled field: `"page"` came from the site's own data, `"ai"` was read by the LLM. Mark the `"ai"` ones for the user to check.
- `paste: true` means no role was found: show `message` and the paste box. Whatever else was found is still in `suggestion`.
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

Other answers:

- **400** `{"error": "Invalid request.", "issues": [...]}`: neither field, or one too long. The UI should prevent these.
- **401**: not signed in, or the token expired. Treat as signed out: sign in again.
- **5xx, or the network failing**: autofill itself is broken. Show something like "Autofill isn't working right now. You can fill in the form yourself." and leave the form as it is.

### Timing

Usually 0.5–2 s. A slow site or the LLM can take longer; the server answers within about 26 s (API Gateway's limit is 30 s). Show a busy state on the button, and keep the form usable meanwhile.

## Open questions for the user

- **Filling over what they typed.** Recommended: fill only fields that are empty, so nothing the user typed is lost. Ask.
- **After sign-in:** reopen the form with the link only, or also run the fill?
- How to mark AI-filled fields (a small "Check this" tag, a highlight, …), and when the mark goes away (when the field is edited, or on save).

## Fitting in

- Read `docs/frontend-structure.md` first: the import rule and where new files go.
- Reuse what's there: `Modal`, the form's field and error styles, the `announcer` (announce what was filled for screen readers), `validateLink` from `domain/validation.ts` for the link.
- The `?scenario=` mock (`api/mockApi.ts`) is how hard-to-reach UI states are shown. A fake autofill answer there would make the failure and paste states easy to see; keep it small.

## Running it locally

```bash
cd ai && uv run uvicorn sendoff_ai.app:app --reload --port 3002   # AI service, AUTH_MODE=dev in ai/.env
```

The AI service needs a Groq key in `ai/.env` (`LLM_API_KEY`) for the LLM step; links read from the page work without the LLM. Good test links: a LinkedIn job (filled from the page), an Indeed job (refused, so the paste box), any Greenhouse or Lever job.

## Not in this step

- Capacity: the LLM runs on Groq's free plan for now, which allows about three LLM reads a minute for the whole app; the busy message covers it. A paid provider is decided before launch.
- Autofill when editing an existing application.
