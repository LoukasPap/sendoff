# sendoff-frontend

Sendoff's web app: React 19, TypeScript and Vite. A spreadsheet-like table of the jobs you applied to, with inline editing, a status history per application, salary ranges, notes, and (signed in) **Fill from link**, which turns a job link or pasted description into a new application. It works as a guest, saved in the browser, or signed in with Google, saved to the account through the API in [`backend/`](../backend/README.md). The root [README](../README.md) has the whole system and the list of features.

## Layouts

`App.tsx` picks one by viewport width:

| Layout | Width | What it is |
| --- | --- | --- |
| Desktop | 1100px and up | The table, with a draft row to add an application and cells edited in place |
| Tablet | 640px to 1099px | A stacked list, with the add form as a card above it |
| Mobile | under 640px | Cards, with the details and the add and edit forms in bottom drawers |

## Where the data comes from

`src/api/index.ts` chooses on every call, so signing in takes effect without a reload:

```mermaid
flowchart LR
    ui["the app"] --> api["api/index.ts"]
    api -->|"?scenario= in the URL, dev server only"| mock["mockApi: in memory, with demo data"]
    api -->|"signed in"| http["httpApi: the backend"]
    api -->|"guest"| local["localApi: localStorage"]
```

- **Guest**: applications and board settings live in this browser. On sign-in a dialog offers to move them to the account (`api/importGuest.ts`), and the browser copy is removed only after every batch is saved.
- **Signed in**: the backend, with a Cognito access token. Sign-in is Cognito's hosted page, authorization code flow with PKCE, so there is no client secret (`api/auth.ts`).
- **Fill from link** is for signed-in users. It calls `POST /ai/autofill` on the AI service ([`ai/`](../ai/README.md)), and the unsaved rows it makes are kept in this browser until they are reviewed or discarded.
- **Gmail** is for signed-in users too, in Board settings (`api/gmail.ts`), and only for the Google account they signed in with. Connect gets Google's consent page from the AI service and goes there; Google sends the browser back to `/?gmail=connected` (or `cancelled`, `missing-permission`, `wrong-account`, `error`), and the app takes that out of the address and reopens Board settings to say how it went.
- **Demo**: on the dev server, any `?scenario=` in the URL uses the in-memory mock, for states that are hard to reach otherwise. Production builds ignore it. See [Demo scenarios](#demo-scenarios).

Salaries are in euros, typed and saved per year. A **Year / Month** switch only changes how they are shown (a twelfth of the yearly figure), and the choice is kept in the browser.

## Run it locally

Needs Node 26.

```bash
cd frontend
cp .env.example .env.local
npm install
npm run dev          # http://localhost:5173
```

With no other setup you are a guest, saved in the browser. To use the real API, start the backend (and the AI service for Fill from link) as the root README describes, and set `VITE_API_URL` (and `VITE_AI_URL`) in `.env.local`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server with hot reload |
| `npm run build` | Typecheck (`tsc -b`) and production build into `dist/` |
| `npm run lint` | oxlint |
| `npm run preview` | Serves the production build |

There is no test runner. CI builds the frontend on every pull request, and a merge to `main` uploads `dist/` to S3 (`scripts/deploy-frontend.sh`).

## Configuration

Vite reads `.env.local` and bakes the `VITE_` values into the build, so none of them can be secret. `.env.example` lists the ones for local work.

| Variable | What it is |
| --- | --- |
| `VITE_API_URL` | The API's address, for example `http://localhost:3001`. In production it is `https://api.sendoff.online`, from Terraform's `api_url` output |
| `VITE_AI_URL` | The AI service, for example `http://localhost:3002`. Optional: Fill from link falls back to `VITE_API_URL`, because in production one address serves both |
| `VITE_COGNITO_DOMAIN`, `VITE_COGNITO_CLIENT_ID` | Cognito's hosted page and app client. Without both, the app is guest-only. The callback address is `/auth/callback` on the site's own origin |
| `VITE_DEV_USER_ID` | Local only. Counts as signed in as this user and sends it as `x-dev-user-id`, which a backend started with `AUTH_MODE=dev` trusts |

## Demo scenarios

These work only with `npm run dev`; a production build, including the live site, ignores them. Add `?scenario=` to the URL. `?scenario=default` is the normal app on demo data. The others show states that are hard to reach:

| Query | Effect |
| --- | --- |
| `?scenario=empty` | No applications |
| `?scenario=loading` | The load never finishes |
| `?scenario=load-error` | The first load fails; Retry succeeds |
| `?scenario=save-error` | The first save, archive or delete of each record fails; Retry succeeds |

Every scenario also fakes Gmail: Connect comes straight back as connected, as `demo@gmail.com`, without Google. And every scenario fakes Fill from link, without sign-in and without the AI service. Each request takes four seconds, and a word in the pasted link or description picks the outcome:

| Word | Effect |
| --- | --- |
| `indeed` | (link only) The page can't be read, so the row asks for the description |
| `busy` | The AI is at its limit, so the row retries later |
| `broken` | Autofill fails |
| `expired` | The session has ended |
| anything else | A suggestion, partly marked as AI-filled |

## What the browser stores

| Key | What |
| --- | --- |
| `sendoff.applications`, `sendoff.board` | A guest's applications and board settings |
| `sendoff.tokens`, `sendoff.login` | The sign-in tokens, and the PKCE state while the sign-in popup is open |
| `sendoff.autofill.<user>` | That user's unsaved Fill from link rows |
| `sendoff-theme`, `sendoff-dark-style`, `sendoff-salary-period` | Light or dark, which dark style (gray or green, picked in Board settings), and salaries per year or month |

## Layout

```
src/
  domain/      types and rules, no React: status history, salary, autofill, filters, validation
  lib/         small helpers: dates, focus, formatting, ids
  data/        demo and seed data
  api/         httpApi, localApi, mockApi, autofill, Cognito sign-in, guest import
  state/       theme, salary period, viewport, live-region announcer
  ui/          generic building blocks: Modal, BottomDrawer, ConfirmDialog, date picker
  shell/       the header and the guest import dialog
  features/
    applications/    the table, tablet list and mobile cards, editing, Fill from link, board settings, the store
    status-history/  the history panel and its steps
  App.tsx, main.tsx  wiring
```

Each layer imports only from the ones above it; nothing checks this automatically, so keep to it by hand. [docs/frontend-structure.md](../docs/frontend-structure.md) has the import rule, what each file in a feature is for, and where a new file goes. Two more notes cover the rules behind the UI: [docs/status-history.md](../docs/status-history.md) and [docs/salary-range.md](../docs/salary-range.md).

A few conventions:

- A component's CSS module sits next to it with the same name.
- Component files export only components (the `react-refresh/only-export-components` lint rule). Shared functions and hooks go in `.ts` files.
- When a component grows past about 250 lines, its state moves into a `useX.ts` hook or a child component.
