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

Then try `http://localhost:3002/ai/health`. The interactive docs are at `/ai/docs` (not served in production).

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
  config.py       settings from the environment
  lambda_api.py   Lambda entry point (Mangum)
tests/
Dockerfile        Lambda image, built from uv.lock
```
