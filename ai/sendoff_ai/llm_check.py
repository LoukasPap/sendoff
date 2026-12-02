"""Checks the configured LLM by hand: sends one prompt, or lists the provider's models.

uv run python -m sendoff_ai.llm_check                   # asks the large model a short question
uv run python -m sendoff_ai.llm_check --tier fast "Hi"  # your own prompt to the fast model
uv run python -m sendoff_ai.llm_check --models          # what the provider serves right now
"""

import argparse
import sys
import time

from openai import OpenAI

from sendoff_ai.config import get_settings
from sendoff_ai.llm import base_url, chat_model, model_name


def main() -> int:
    parser = argparse.ArgumentParser(description='Check the configured LLM.')
    parser.add_argument(
        'prompt', nargs='?', default='In one sentence: what is a follow-up email after a job interview?'
    )
    parser.add_argument('--tier', choices=['large', 'fast'], default='large')
    parser.add_argument('--models', action='store_true', help="list the provider's models and exit")
    args = parser.parse_args()

    settings = get_settings()
    print(f'provider: {settings.LLM_PROVIDER}  url: {base_url(settings)}')

    if args.models:
        key = settings.LLM_API_KEY.get_secret_value() if settings.LLM_API_KEY else 'unused'
        for model in sorted(OpenAI(base_url=base_url(settings), api_key=key).models.list(), key=lambda m: m.id):
            print(f'  {model.id}')
        return 0

    print(f'model: {model_name(settings, args.tier)} ({args.tier})')
    started = time.perf_counter()
    reply = chat_model(settings, args.tier).invoke(args.prompt)
    elapsed = time.perf_counter() - started
    usage = reply.usage_metadata or {}
    print(f'\n{reply.text}\n')
    print(f'{elapsed:.1f}s, {usage.get("input_tokens", "?")} tokens in, {usage.get("output_tokens", "?")} out')
    return 0


if __name__ == '__main__':
    sys.exit(main())
