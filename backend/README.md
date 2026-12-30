# sendoff-backend

Sendoff's Node API and its event pipeline: Express 5 and TypeScript, run on Lambda through `serverless-http`. It stores each user's job applications and board settings in DynamoDB, and turns every change into an event. The `/ai/*` routes belong to the Python service in [`ai/`](../ai/README.md), not to this one.

## What it contains

Three Lambdas, built from one codebase:

| Lambda | Entry point | What it does |
| --- | --- | --- |
| `api` | `lambda/api.ts` | The HTTP API, behind API Gateway |
| `publisher` | `lambda/publisher.ts` | Reads the applications table's stream and puts one domain event per change on the EventBridge bus |
| `worker` | `lambda/worker.ts` | Takes events from SQS and writes them to the activity table; messages that keep failing go to the dead-letter queue |

`app.ts`, `publisher.ts` and `worker.ts` in this folder run the same code locally, without Lambda.

## API

Every route except `/health` needs a signed-in user. The user id comes from the verified token and is part of every DynamoDB key, so a user only ever sees their own data.

| Route | What it does |
| --- | --- |
| `GET /health` | Public status check |
| `GET /applications` | The user's applications |
| `POST /applications` | Creates one (201). A new application starts with a single Applied step unless it brings a `statusHistory` |
| `POST /applications/import` | Adds applications made as a guest, up to 100 at a time, keeping their ids. Safe to repeat: an id the user already has is skipped |
| `PATCH /applications/:id` | Changes any fields, the whole `statusHistory`, or `archived` (archiving is a patch). 404 when the user has no such application |
| `DELETE /applications/:id` | Deletes one (204) |
| `GET /settings` | The user's board settings, or the defaults |
| `PUT /settings` | Replaces them: `hidden` columns (`foundAt`, `recruiter`, `notes`, `dateApplied`) and `staleDays` (1 to 365, 14 by default) |

An application has a role, company, salary, found-at, notes, an optional job link, and an optional recruiter name and email (`recruiterName`, `recruiterEmail`; either can be set without the other). The salary is one value, or a range: `salary` is the single value or the low end, and `salaryMax` is the high end (`null` means a single value), never below `salary`. See [docs/salary-range.md](../docs/salary-range.md). The status is a history of steps, and `status` and `dateApplied` are derived from it, so they can't disagree with it. See [docs/status-history.md](../docs/status-history.md).

Input is validated with Zod (`src/schemas.ts`), mirroring the frontend's rules; unknown keys are dropped. Errors come back as JSON from one handler (`src/errors.ts`).

## Events

The routes only write to DynamoDB; none of them publishes an event. The table's stream feeds the publisher, so no event is lost when a write succeeds.

```mermaid
flowchart LR
    api["api Lambda"] -->|"writes"| apps[("applications")]
    apps -->|"stream"| pub["publisher"]
    pub -->|"application.created / updated / archived / deleted"| bus{{"EventBridge bus"}}
    bus -->|"rule: activity"| sqs["SQS"]
    sqs --> worker["worker"]
    worker --> activity[("application-activity")]
    sqs -.->|"keeps failing"| dlq["Dead-letter queue"]
```

Event ids come from the stream record, so a retry never logs an event twice. The mapping from stream records to events is in `src/events.ts`; see `src/publish-events.ts`, `src/handle-batch.ts` and `src/process-message.ts` for the two Lambdas' logic.

## Authentication

`AUTH_MODE=cognito` verifies Cognito access tokens with `aws-jwt-verify` and needs `COGNITO_USER_POOL_ID` and `COGNITO_CLIENT_ID`. `AUTH_MODE=dev` trusts an `x-dev-user-id` header instead, for local work, and the app refuses to start with it when `NODE_ENV=production`.

## Run it locally

Needs Node 26 and the local AWS emulators from the repo root (`docker compose up -d`).

```bash
cd backend
cp .env.example .env
npm install
npm run dev         # API on http://localhost:3001
npm run publisher   # second terminal: reads the table's stream, sends events to the bus
npm run worker      # third terminal: writes the activity log
```

Try `http://localhost:3001/health`. `npm run dev:aws` and `npm run worker:aws` run the same code against real AWS, reading `.env.aws`.

| Command | What it does |
| --- | --- |
| `npm test` | Tests (Node test runner). They need DynamoDB on `DYNAMODB_ENDPOINT` |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Bundles the three Lambdas with esbuild into `dist/` |

## Configuration

Read and validated once at startup (`src/config.ts`), so a bad setup fails at once. `.env.example` lists the values for local work.

| Variable | Default | What it is |
| --- | --- | --- |
| `PORT` | `3001` | Port for `npm run dev` |
| `CORS_ORIGINS` | `http://localhost:5173` | Browser origins allowed to call the API, comma-separated |
| `AWS_REGION` | `eu-central-1` | |
| `TABLE_NAME` | `applications` | The applications table |
| `ACTIVITY_TABLE_NAME` | `application-activity` | Where the worker writes |
| `SETTINGS_TABLE_NAME` | `user-settings` | One item per user |
| `EVENT_BUS_NAME` | `sendoff` | Where the publisher sends events |
| `SQS_QUEUE_URL`, `SQS_DLQ_URL` | none | The worker's queue and its dead-letter queue |
| `DYNAMODB_ENDPOINT`, `EVENTBRIDGE_ENDPOINT`, `SQS_ENDPOINT` | none | Point the SDK at LocalStack; leave unset on AWS |
| `AUTH_MODE` | `cognito` | `cognito` or `dev` |

## Logging

Structured JSON from Pino: one line per request, written when the response finishes, tagged with the API Gateway request id and the user id. `/health` is not logged. On AWS the lines go to CloudWatch Logs, where Logs Insights can query them. `LOG_LEVEL` sets the level, and the tests turn it off.

## Layout

```
app.ts, publisher.ts, worker.ts   local entry points
lambda/                           Lambda handlers: api, publisher, worker
src/
  build-app.ts                    the Express app: logging, CORS, auth, routes
  routes/                         applications, settings
  schemas.ts                      Zod schemas, salary range rules
  repository.ts, settings.ts      DynamoDB access
  status-history.ts               status steps, and the status and date derived from them
  auth.ts, config.ts, errors.ts, logger.ts
  events.ts, publish-events.ts    stream records to events, and sending them to the bus
  handle-batch.ts, process-message.ts, activity.ts   the worker
test/                             API, events, publisher, worker, settings and Lambda tests
```
