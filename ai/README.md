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

Locally `AUTH_MODE=dev` trusts an `x-dev-user-id` header instead of a real sign-in, like the Node API. Every route except `/ai/health` needs it. Then try `http://localhost:3002/ai/health`. The interactive docs are at `/ai/docs` (not served in production).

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
- **LLM capacity:** Groq's free plan allows about 8k tokens a minute, so roughly 3 LLM reads a minute for the whole app; above that, answers come back with `busy: true`. Links read without the LLM don't count. Before users get AI features, move to a provider with room: Bedrock if AWS raises its quota for the model, otherwise Groq's paid plan.

## On AWS

- **Address:** `https://api.sendoff.online/ai/…`, on the same HTTP API as the Node routes (`terraform/aws/ai.tf`). The gateway checks the Cognito token on every `/ai/*` route except `GET /ai/health` and the CORS preflights, and the service checks it again (`auth.py`).
- **Lambda:** `sendoff-ai-api`, an arm64 container image, 512 MB, 29 s timeout. Mangum hands it the gateway's events (`lambda_api.py`).
- **Image:** CI builds it on every pull request and pushes it to the `sendoff-ai` ECR repository, tagged with the commit, only on a merge to `main`. Tags are immutable. Terraform points the Lambda at the image's digest, so each deploy runs exactly the image CI built.
- **Groq key:** an SSM SecureString parameter. The Lambda gets only its name (`LLM_API_KEY_PARAMETER`) and reads it at startup (`config.py`). CI fills it from the `GROQ_API_KEY` secret.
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
