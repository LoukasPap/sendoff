"""Runs autofill by hand on links or pasted text, and shows what it found, where from, and what it cost.

uv run python -m sendoff_ai.autofill_check LINK [LINK ...]
uv run python -m sendoff_ai.autofill_check --text job.txt [--url LINK]   # as if the user pasted job.txt
"""

import argparse
import sys
import time
from pathlib import Path

from sendoff_ai.autofill import Autofill, autofill_link, autofill_text, extraction_model
from sendoff_ai.config import get_settings
from sendoff_ai.fetch import FetchError


def main() -> int:
    parser = argparse.ArgumentParser(description='Run autofill on job links or pasted text.')
    parser.add_argument('links', nargs='*', help='job links to read')
    parser.add_argument('--text', type=Path, help='a file with job text, read as if pasted')
    parser.add_argument('--url', help='the link that goes with --text, if any')
    args = parser.parse_args()
    if not args.links and not args.text:
        parser.error('give links, or --text')

    model_for = extraction_model(get_settings())
    if args.text:
        started = time.monotonic()
        show(autofill_text(args.text.read_text(encoding='utf-8'), url=args.url, model_for=model_for), started)
    for link in args.links:
        print(f'\n{link}')
        started = time.monotonic()
        try:
            show(autofill_link(link, model_for=model_for), started)
        except FetchError as error:
            status = f' {error.status}' if error.status else ''
            print(f'  failed: {error.reason}{status}: {error.message}')
    return 0


def show(result: Autofill, started: float) -> None:
    suggestion = result.suggestion
    for name in ('role', 'company', 'salary', 'salary_max', 'found_at'):
        value = getattr(suggestion, name)
        source = suggestion.sources.get(name)
        print(f'  {name:<9} {value!s:<50} {f"({source})" if source else ""}')
    if suggestion.notes:
        source = suggestion.sources.get('notes')
        print(f'  notes ({source}):')
        for line in suggestion.notes.splitlines():
            print(f'    {line}')
    ai = result.ai
    if ai is None:
        llm = 'not needed'
    else:
        usage = ai.usage
        llm = f'{ai.error or ("read a job" if ai.details else "not a job posting")}'
        if usage:
            llm += f', {usage.model}, {usage.input_tokens} in / {usage.output_tokens} out, {usage.ms} ms'
    print(f'  LLM: {llm}')
    print(f'  total: {round((time.monotonic() - started) * 1000)} ms')


if __name__ == '__main__':
    sys.exit(main())
