# sendoff

A job-application tracker: a spreadsheet-like table of the jobs you applied to, with inline editing, status tracking, salary ranges and notes. Use it as a guest (saved in your browser) or sign in with Google to keep your applications in the cloud and fill a new one from a job link with AI.

**Live:** https://sendoff.online

## Architecture

```mermaid
flowchart LR
    user([Browser])

    subgraph site["sendoff.online"]
        dns["Route 53"]
        cdn["CloudFront<br/>ACM certificate, HSTS"]
        s3[("S3<br/>React app")]
    end

    subgraph cloud["api.sendoff.online"]
        gw["API Gateway<br/>HTTP API"]
        api["Lambda api<br/>Express"]
        ai["Lambda ai-api<br/>FastAPI"]
        apps[("DynamoDB<br/>applications")]
        pub["Lambda publisher"]
        bus{{"EventBridge bus<br/>sendoff"}}
        sqs["SQS"]
        dlq["Dead-letter queue<br/>alarm emails the operator"]
        worker["Lambda worker"]
        activity[("DynamoDB<br/>application-activity")]
    end

    cognito["Cognito Hosted UI<br/>Google sign-in only"]
    groq["Groq<br/>LLM"]
    local[("localStorage<br/>in the browser")]

    user --> dns --> cdn --> s3
    user -.->|"guest: no API calls, data stays here"| local
    user -.->|"sign in"| cognito
    user -->|"signed in: API calls with the Cognito token"| gw
    gw -->|"/ai/* (token checked here)"| ai
    gw -->|"everything else"| api
    ai --> groq
    api --> apps
    apps -->|"stream"| pub
    pub --> bus
    bus -->|"rule: activity"| sqs
    sqs --> worker
    sqs -.->|"messages that keep failing"| dlq
    worker --> activity
```

- **Frontend** (`frontend/`): React 19, TypeScript, Vite, served from S3 through CloudFront. Guests use `localStorage`; on sign-in their applications are imported to the account.
- **API** (`backend/`): Express 5 on Node, run on Lambda through `serverless-http`. Validates input with Zod, verifies Cognito access tokens, and stores applications in DynamoDB. An application's salary is one value or a range ([docs/salary-range.md](docs/salary-range.md)). See [backend/README.md](backend/README.md).
- **AI service** (`ai/`): Python and FastAPI, run on Lambda as an arm64 container image through Mangum. API Gateway sends every `/ai/*` route to it and everything else to the Node API; the gateway checks the Cognito token on `/ai/*` (only `/ai/health`, the Gmail callback and CORS preflights are open). `POST /ai/autofill` turns a job link or pasted text into the values for a new application: it reads the page without the LLM first and asks the LLM only for what is still empty. The LLM is an open-weight model on Groq, called through LangChain. The Groq key is in SSM Parameter Store, and the image is built and pushed to ECR by CI. See [ai/README.md](ai/README.md).
- **Events**: the API only writes to DynamoDB. The table's stream feeds a publisher Lambda that turns each change into a domain event (`application.created`, `.updated`, `.archived`, `.deleted`) and puts it on an EventBridge bus, so no event is lost when a write succeeds. A rule routes events to SQS, where a worker Lambda writes an activity log; messages that keep failing go to a dead-letter queue. Event ids come from the stream record, so retries never log an event twice.
- **Logging**: structured JSON logs, readable in CloudWatch Logs Insights: Pino in the API, one line per request tagged with the API Gateway request id, and one line per autofill call in the AI service.
- **Domain and HTTPS**: `sendoff.online` is registered at GoDaddy, with its nameservers set to a Route 53 zone. `sendoff.online` and `www.sendoff.online` serve the same site through CloudFront with a free ACM certificate (in us-east-1, as CloudFront requires), TLS 1.2 or newer, and an HSTS header (one year, subdomains included). `api.sendoff.online` is an API Gateway custom domain with its own certificate in eu-north-1; the API's `execute-api` address still works. Certificates validate through DNS records in the zone and renew by themselves.
- **Infrastructure** (`terraform/`): everything is Terraform. `modules/sendoff` holds the shared resources (tables and stream, event bus and rules, SQS, Cognito, the KMS key for Gmail tokens), `aws/` adds the Lambdas (Node and the AI container), API Gateway, S3/CloudFront, the domain (Route 53, certificates) and the GitHub deploy role, and `local/` points the module at LocalStack.
- **CI/CD** (`.github/workflows/ci.yml`): every pull request runs the backend tests against DynamoDB Local, the AI service's lint and tests, builds the AI container image, and builds the frontend. A merge to `main` deploys: GitHub Actions assumes an AWS role through OIDC (no stored AWS keys), pushes the AI image, runs `terraform apply`, and uploads the frontend.

## Features

- Add an application in an in-table draft row, with validation.
- **Fill from link** (signed in): paste a job's link or its description and the application is filled in for you. Each request becomes an unsaved row at the top of the list, up to three are read at once, and they survive a reload. A row marked **Needs review** opens the new-application form with the suggestion; fields filled by AI carry a sparkle, and nothing is saved until you press Save. **Review later** keeps the row, **Discard** removes it. When a site can't be read, the row asks for the job's description instead. On mobile the add button offers **Add manually** and **Fill from link**.
- Edit any cell in place: Enter saves, Esc cancels, Tab / Shift+Tab moves to the next cell. Notes open in a floating editor.
- Status is a history of steps (Applied → Interview → Offer …), each with an optional date. The status cell opens a panel under the row to add, insert, change or remove steps, with a keyboard-navigable calendar. See [docs/status-history.md](docs/status-history.md).
- Salary is a single value or a range (a minimum and a maximum), in euros, shown and edited in the table, the details drawer and the forms. It is always typed and saved per year. A **Year / Month** switch, next to the board settings gear (in Board settings on mobile), shows it per month instead, a twelfth of the yearly figure; the choice is kept in the browser.
- Save the link to the job posting on each application.
- Board settings: hide the found-at, notes and date-applied columns, and choose after how many days an open application with no status change is flagged as stale (14 by default). Saved to the account when signed in, otherwise in the browser.
- Three layouts: the table on desktop, a stacked list on tablet, and cards with bottom drawers on mobile. On mobile the details drawer shows the latest status with the full history on request, and the edit drawer saves the fields and the status history together.
- Search by role or company, filter by status, sort by date.
- Archive or delete a record from its ⋮ menu; failed saves keep the edit with Retry / Discard.
- Light and dark theme, empty / loading / error states, and screen-reader announcements.

## Run it locally

Needs Node 26, Docker, a LocalStack auth token (`LOCALSTACK_AUTH_TOKEN`), and [uv](https://docs.astral.sh/uv/) for the AI service.

```bash
# 1. Local AWS (LocalStack), Cognito emulator, Grafana, and the local Terraform apply
docker compose up -d

# 2. API on http://localhost:3001, the event publisher and the event worker
cd backend
cp .env.example .env
npm install
npm run dev
npm run publisher   # in a second terminal: reads the table's stream, sends events to the bus
npm run worker      # in a third terminal: writes the activity log

# 3. AI service on http://localhost:3002 (only needed for Fill from link)
cd ai
cp .env.example .env   # set LLM_API_KEY from console.groq.com (free tier)
uv sync
uv run uvicorn sendoff_ai.app:app --reload --port 3002

# 4. Frontend on http://localhost:5173
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

Locally the API and the AI service run with `AUTH_MODE=dev`, which trusts an `x-dev-user-id` header instead of a real sign-in. The frontend uses them when `frontend/.env.local` sets `VITE_API_URL` and `VITE_DEV_USER_ID` (the dev user it counts as signed in as), and `VITE_AI_URL` to point Fill from link at the local AI service. Without a sign-in it is a guest, saved in the browser, and on the dev server `?scenario=` in the URL uses an in-memory mock (see below). See [frontend/README.md](frontend/README.md).

### Useful commands

| Where | Command | What it does |
| --- | --- | --- |
| `backend/` | `npm test` | Tests (Node test runner, needs DynamoDB on `DYNAMODB_ENDPOINT`) |
| `backend/` | `npm run typecheck` | TypeScript check |
| `backend/` | `npm run build` | Bundles the Lambdas (api, publisher, worker) with esbuild into `dist/` |
| `ai/` | `uv run pytest` | Tests (they never call a real model) |
| `ai/` | `uv run ruff check .` | Lint (`uv run ruff format --check .` too, as CI does) |
| `frontend/` | `npm run build` | Typecheck and production build |
| `frontend/` | `npm run lint` | oxlint |

### Mock API scenarios

On the dev server (`npm run dev`), add `?scenario=` to the URL to see states that are hard to reach otherwise. Production builds ignore it.

| Query | Effect |
| --- | --- |
| `?scenario=empty` | No applications |
| `?scenario=loading` | Load never finishes |
| `?scenario=load-error` | First load fails; Retry succeeds |
| `?scenario=save-error` | First save, archive or delete of each record fails; Retry succeeds |

Any `?scenario=` (including `?scenario=default`) also fakes Fill from link, without sign-in and without the AI service. Each request takes four seconds, and a word in the pasted link or description picks the outcome:

| Word | Effect |
| --- | --- |
| `indeed` | (link only) The page can't be read, so the row asks for the description |
| `busy` | The AI is at its limit, so the row retries later |
| `broken` | Autofill fails |
| `expired` | The session has ended |
| anything else | A suggestion, partly marked as AI-filled |

## Deploy

Merging to `main` deploys automatically. To deploy by hand (needs AWS credentials and `terraform/aws/secrets.auto.tfvars`, see the `.example` file next to it):

```bash
cd backend && npm run build && cd ..
terraform -chdir=terraform/aws apply
bash scripts/deploy-frontend.sh
```

The frontend is built against the API's address from the `api_url` output, which is `https://api.sendoff.online`.

### The domain

The Route 53 zone is in `terraform/aws/dns.tf`. At the registrar, the domain's nameservers must be the zone's four (`terraform -chdir=terraform/aws output domain_nameservers`); they aren't secret. The certificates validate and renew through records in that zone, so keep both the nameservers and the validation records in place. Because browsers remember the HSTS header for a year, HTTPS has to keep working on the domain. Cognito's callback and sign-out URLs and the API's CORS origins list the site's addresses, so a new address has to be added to both (`local.site_hosts` in `dns.tf` feeds them).

## Project structure

```
frontend/src/           layered; see docs/frontend-structure.md for the import rule
  domain/               types and rules: status history, salary, autofill, filters, validation
  lib/                  small helpers: dates, focus, formatting, ids
  data/                 demo and seed data
  api/                  httpApi (backend), localApi (guest), mockApi, autofill, Cognito auth, guest import
  state/                theme, salary period (year or month), viewport, live-region announcer
  ui/                   generic building blocks: Modal, BottomDrawer, date picker
  shell/                header and guest import dialog
  features/
    applications/       the table, tablet list and mobile cards, editing, Fill from link, board settings, the store
    status-history/     the history panel and its steps
backend/
  app.ts, publisher.ts, worker.ts   local entry points
  lambda/                Lambda handlers (api, publisher, worker)
  src/                   Express app, routes, auth, repository, stream-to-event mapping, publisher, logger
  test/                  API, events, publisher, worker and Lambda tests
  README.md              the API, events and configuration in detail
ai/
  sendoff_ai/            FastAPI app, autofill (page readers and the LLM step), safe fetching, auth, LLM setup
  tests/
  Dockerfile             the Lambda container image
terraform/
  modules/sendoff/       shared resources
  aws/                   production (AWS): Lambdas, API Gateway, CloudFront and S3, domain and certificates, deploy role
  local/                 LocalStack
docs/                    notes on the status history, salary range, frontend structure and the autofill UI
scripts/deploy-frontend.sh
```

## License

All rights reserved. The code is public to read, not to reuse; see [LICENSE](LICENSE).
