# sendoff-ai

Sendoff's AI service: Python, FastAPI, and LangChain for the LLM calls. It serves every `/ai/*` route. API Gateway sends those requests to this service's Lambda and everything else to the Node API. It doesn't touch the applications table: it only suggests values, and the frontend saves them through the Node API.

## Run it locally

Needs [uv](https://docs.astral.sh/uv/). uv installs Python 3.13 on its own.

```bash
cd ai
cp .env.example .env
uv sync
uv run uvicorn sendoff_ai.app:app --reload --port 3002
```

Locally `AUTH_MODE=dev` trusts an `x-dev-user-id` header instead of a real sign-in, like the Node API. Every route except `/ai/health` and the Gmail callback needs it. Then try `http://localhost:3002/ai/health`. The interactive docs are at `/ai/docs` (not served in production).

## The LLM

The service calls open-weight models through the OpenAI chat API, using LangChain's `ChatOpenAI` (`sendoff_ai/llm.py`). Set the provider in `.env`:

| `LLM_PROVIDER` | What it is | Needs |
| --- | --- | --- |
| `groq` (default) | Groq's hosted open models, the same in development and production | `LLM_API_KEY` from console.groq.com (free tier) |
| `openai-compatible` | Any other server that speaks the OpenAI API (vLLM, Ollama, Cloudflare Workers AI, …) | `LLM_BASE_URL`, `LLM_MODEL`, and a key if the server wants one |

There are two model tiers: `large` extracts, matches and drafts, and `fast` does cheap first passes. Groq's defaults are in `llm.py`; `LLM_MODEL` and `LLM_FAST_MODEL` override them. To check the setup by hand:

```bash
uv run python -m sendoff_ai.llm_check             # one prompt to the large model, with timing and tokens
uv run python -m sendoff_ai.llm_check --models    # the models the provider serves now
```

The tests never call a real model.

## Autofill

`POST /ai/autofill` takes `{"url": …}` or `{"text": …, "url"?: …}` and answers with values for the new-application form. A link is read without the LLM first (the site's API, the page's JobPosting data, or the site's own markup); the LLM only fills what that left empty. Pasted text goes straight to the LLM. When no role was found, the answer has a `message` saying why and `paste: true`, so the form can ask for the job's text; `busy: true` says the LLM provider was at its limit, so the same request can be tried again in a minute.

Each call writes one JSON line to stdout (CloudWatch on AWS): the site, which reader found the job, the fields found, the fetch error, the LLM's tokens and time. The link is logged only when reading it failed; the page, the pasted text and the user never are. To try it by hand:

```bash
uv run python -m sendoff_ai.autofill_check LINK [LINK ...]
uv run python -m sendoff_ai.autofill_check --text job.txt [--url LINK]
```

### Limits

- **Time:** one autofill has 26 s in all (`AUTOFILL_SECONDS` in `autofill/suggest.py`), under the Lambda's 29 s. The LLM gets at most 8 s of it, and isn't asked at all with less than 4 s left.
- **LLM capacity:** Groq's free plan allows about 8k tokens a minute, so roughly 3 LLM reads a minute for the whole app; above that, answers come back with `busy: true`. Links read without the LLM don't count. Groq's paid Developer plan has far higher limits.

## Gmail (in progress)

Connecting Gmail lets Sendoff send follow-up emails from the user's own account. The service asks Google only for `gmail.send`, so it can send mail but never read it. It uses the same Google client as sign-in, but connecting is a separate consent: Cognito's sign-in doesn't give us tokens for Google's APIs.

| Route | Sign-in | What it does |
| --- | --- | --- |
| `POST /ai/gmail/connect` | yes | Returns `{url}`, Google's consent page. A page navigation can't carry our token, so the frontend asks for the link first. |
| `GET /ai/gmail/callback` | no | Where Google sends the browser back. Saves the connection, then redirects to the site with `?gmail=connected`, `cancelled`, `missing-permission` (the user unticked sending), `wrong-account` or `error`. |
| `GET /ai/gmail` | yes | `{connected, email, needsReconnect}`. `needsReconnect` means Google no longer accepts the token. |
| `DELETE /ai/gmail` | yes | Revokes the token at Google and deletes it. The row is deleted even if Google doesn't answer. |

The callback can't carry a sign-in token, so connect first saves a row under a random `state`, holding the user's id and the PKCE verifier. Google sends the `state` back, and the callback takes the row and deletes it in one call: each `state` works once, and only for 10 minutes. The callback only ever redirects to `APP_URL`, never to an address from the request.

The Gmail account is always the Google account the user signed in with. Cognito names a Google user `Google_<their Google account id>`, so connect reads that id from the sign-in token, passes it to Google as `login_hint` so the consent page opens on that account, and saves it in the `state` row. Google still offers "Use another account", so the callback compares the account Google answers for with the saved id: another account's token is revoked, nothing is saved, and the site gets `wrong-account`. The local dev user has no Google account, so locally there is no hint and no check.

Each connection is a `gmail#<userId>` row in `ai-integrations`: the Gmail address, when it was connected, and the refresh token encrypted with the KMS key, bound to the user's id so it decrypts only for that user. The Google client secret is read from SSM the first time it's needed, not at startup. Without `GOOGLE_CLIENT_ID` Gmail is off: connect and disconnect answer 503, and status says not connected. Locally, the table and the key come from LocalStack.

Each Gmail action writes one JSON line (`"event": "gmail"`) with its outcome. Tokens, codes, `state`, email addresses and user ids are never logged, and uvicorn's local request log leaves out query strings, where the callback gets Google's code. The tests use a fake Google and `moto` for DynamoDB and KMS.

While the Google app is in Testing, only its listed test users can connect, and each connection lasts 7 days. Once it's published but not yet verified by Google, users see an "unverified app" warning, and at most 100 can connect over the project's lifetime.

## On AWS

- **Address:** `https://api.sendoff.online/ai/…`, on the same HTTP API as the Node routes (`terraform/aws/ai.tf`). The gateway checks the Cognito token on every `/ai/*` route except `GET /ai/health`, the CORS preflights and `GET /ai/gmail/callback`, and the service checks it again (`auth.py`).
- **Lambda:** `sendoff-ai-api`, an arm64 container image, 512 MB, 29 s timeout. Mangum hands it the gateway's events (`lambda_api.py`).
- **Image:** CI builds it on every pull request and pushes it to the `sendoff-ai` ECR repository, tagged with the commit, only on a merge to `main`. Tags are immutable. Terraform points the Lambda at the image's digest, so each deploy runs exactly the image CI built.
- **Groq key:** an SSM SecureString parameter. The Lambda gets only its name (`LLM_API_KEY_PARAMETER`) and reads it at startup (`config.py`). CI fills it from the `GROQ_API_KEY` secret.
- **Gmail connections:** the `ai-integrations` DynamoDB table, with each refresh token encrypted by a KMS key (about $1 a month). The Google client secret is another SSM SecureString. The Lambda's role can use only these; it has no access to the applications table.
- **Logs:** CloudWatch, one JSON line per autofill (see above), readable in Logs Insights.

## Commands

| Command | What it does |
| --- | --- |
| `uv run pytest` | Tests |
| `uv run ruff check .` | Lint |
| `uv run ruff format .` | Format (`--check` in CI) |
| `docker build -t sendoff-ai .` | Lambda container image |
| `uv add <pkg>` / `uv add --dev <pkg>` | Add a dependency (updates `uv.lock`) |

## Layout

```
sendoff_ai/
  app.py          FastAPI app and the health route
  autofill_api.py POST /ai/autofill and its log line
  autofill/       reading a job: site APIs, JobPosting data, site markup, the LLM step
  autofill_check.py  command-line autofill on links or text
  gmail.py        connecting Gmail: Google's consent flow and the encrypted refresh tokens
  gmail_api.py    the /ai/gmail routes and their log line
  fetch.py        fetching job pages safely (public addresses only, size and time limits)
  auth.py         who is calling: Cognito access tokens, or x-dev-user-id with AUTH_MODE=dev
  errors.py       JSON errors in the Node API's shape
  config.py       settings from the environment
  llm.py          the chat model for each tier, from the provider settings
  llm_check.py    command-line check of the configured model
  lambda_api.py   Lambda entry point (Mangum)
tests/
Dockerfile        Lambda image, built from uv.lock
```
