# sendoff-ai

Sendoff's AI service: Python, FastAPI, and later LangChain/LangGraph. It serves every `/ai/*` route. API Gateway sends those requests to this service's Lambda and everything else to the Node API. It only reads the applications table: changes go through events that the Node backend applies.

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
  app.py          FastAPI app and routes
  auth.py         who is calling: Cognito access tokens, or x-dev-user-id with AUTH_MODE=dev
  errors.py       JSON errors in the Node API's shape
  config.py       settings from the environment
  llm.py          the chat model for each tier, from the provider settings
  llm_check.py    command-line check of the configured model
  lambda_api.py   Lambda entry point (Mangum)
tests/
Dockerfile        Lambda image, built from uv.lock
```
