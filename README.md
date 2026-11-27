# sendoff

A job-application tracker: a spreadsheet-like table of the jobs you applied to, with inline editing, status tracking and notes. Use it as a guest (saved in your browser) or sign in with Google to keep your applications in the cloud.

**Live:** https://d32w1nhhbiltvn.cloudfront.net

## Architecture

```
Browser ── CloudFront ── S3 (React app)
   │
   └── API Gateway (HTTP API) ── Lambda "api" (Express) ── DynamoDB "applications"
                                                                │ stream
                                                   Lambda "publisher"
                                                                │
                                                   EventBridge bus "sendoff"
                                                                │ rule "activity"
                                     SQS ── Lambda "worker" ── DynamoDB "application-activity"
                                      └── DLQ (failed messages, alarm emails the operator)
Sign-in: Cognito Hosted UI, Google only.
```

- **Frontend** (`frontend/`): React 19, TypeScript, Vite. Guests use `localStorage`; on sign-in their applications are imported to the account.
- **API** (`backend/`): Express 5 on Node, run on Lambda through `serverless-http`. Validates input with Zod, verifies Cognito access tokens, and stores applications in DynamoDB.
- **Events**: the API only writes to DynamoDB. The table's stream feeds a publisher Lambda that turns each change into a domain event (`application.created`, `.updated`, `.archived`, `.deleted`) and puts it on an EventBridge bus, so no event is lost when a write succeeds. A rule routes events to SQS, where a worker Lambda writes an activity log; messages that keep failing go to a dead-letter queue. Event ids come from the stream record, so retries never log an event twice.
- **Logging**: structured JSON logs with Pino, one line per request, tagged with the API Gateway request id, readable in CloudWatch Logs Insights.
- **Infrastructure** (`terraform/`): everything is Terraform. `modules/sendoff` holds the shared resources (tables and stream, event bus and rules, SQS, Cognito), `aws/` adds Lambda, API Gateway, S3/CloudFront and the GitHub deploy role, and `local/` points the module at LocalStack.
- **CI/CD** (`.github/workflows/ci.yml`): every pull request runs the backend tests against DynamoDB Local and builds the frontend. A merge to `main` deploys: GitHub Actions assumes an AWS role through OIDC (no stored AWS keys), runs `terraform apply`, and uploads the frontend.

## Features

- Add an application in an in-table draft row, with validation.
- Edit any cell in place: Enter saves, Esc cancels, Tab / Shift+Tab moves to the next cell. Notes open in a floating editor.
- Status is a history of steps (Applied → Interview → Offer …), each with an optional date. The status cell opens a panel under the row to add, insert, change or remove steps, with a keyboard-navigable calendar. See [docs/status-history.md](docs/status-history.md).
- Three layouts: the table on desktop, a stacked list on tablet, and cards with bottom drawers on mobile. On mobile the details drawer shows the latest status with the full history on request, and the edit drawer saves the fields and the status history together.
- Search by role or company, filter by status, sort by date.
- Archive or delete a record from its ⋮ menu; failed saves keep the edit with Retry / Discard.
- Light and dark theme, empty / loading / error states, and screen-reader announcements.

## Run it locally

Needs Node 26, Docker and a LocalStack auth token (`LOCALSTACK_AUTH_TOKEN`).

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

# 3. Frontend on http://localhost:5173
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

Locally the API runs with `AUTH_MODE=dev`, which trusts an `x-dev-user-id` header instead of a real sign-in. Without `VITE_API_URL` the frontend runs on an in-memory mock.

### Useful commands

| Where | Command | What it does |
| --- | --- | --- |
| `backend/` | `npm test` | Tests (Node test runner, needs DynamoDB on `DYNAMODB_ENDPOINT`) |
| `backend/` | `npm run typecheck` | TypeScript check |
| `backend/` | `npm run build` | Bundles the Lambdas (api, publisher, worker) with esbuild into `dist/` |
| `frontend/` | `npm run build` | Typecheck and production build |
| `frontend/` | `npm run lint` | oxlint |

### Mock API scenarios

Add `?scenario=` to the frontend URL to see states that are hard to reach otherwise:

| Query | Effect |
| --- | --- |
| `?scenario=empty` | No applications |
| `?scenario=loading` | Load never finishes |
| `?scenario=load-error` | First load fails; Retry succeeds |
| `?scenario=save-error` | First save, archive or delete of each record fails; Retry succeeds |

## Deploy

Merging to `main` deploys automatically. To deploy by hand (needs AWS credentials and `terraform/aws/secrets.auto.tfvars`, see the `.example` file next to it):

```bash
cd backend && npm run build && cd ..
terraform -chdir=terraform/aws apply
bash scripts/deploy-frontend.sh
```

## Project structure

```
frontend/src/           layered; see docs/frontend-structure.md for the import rule
  domain/               types and rules: status history, filters, validation
  lib/                  small helpers: dates, focus, formatting, ids
  data/                 demo and seed data
  api/                  httpApi (backend), localApi (guest), mockApi, Cognito auth, guest import
  state/                theme, viewport, live-region announcer
  ui/                   generic building blocks: Modal, BottomDrawer, date picker
  shell/                header and guest import dialog
  features/
    applications/       the table, tablet list and mobile cards, editing, the store
    status-history/     the history panel and its steps
backend/
  app.ts, publisher.ts, worker.ts   local entry points
  lambda/                Lambda handlers (api, publisher, worker)
  src/                   Express app, routes, auth, repository, stream-to-event mapping, publisher, logger
  test/                  API, events, publisher, worker and Lambda tests
terraform/
  modules/sendoff/       shared resources
  aws/                   production (AWS)
  local/                 LocalStack
scripts/deploy-frontend.sh
```

## License

All rights reserved. The code is public to read, not to reuse; see [LICENSE](LICENSE).
