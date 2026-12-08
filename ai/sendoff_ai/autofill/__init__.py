"""Autofill: suggested values for a new application, from a job link.

Step by step, cheapest first:
1. the site's public API, for the few sites that have one and no page data (Greenhouse);
2. the JobPosting data embedded in the page (most sites), else the page's own markup for a few (LinkedIn's
   job card); no LLM;
3. the page's text through the LLM, when the role or company is still missing, or the pay is but the text
   mentions money. It only fills what 1–2 left empty. Pasted text goes straight to the LLM.

The modules inside:
- `suggest`: reads a link or pasted text and turns what it found into the form's values;
- `ai`: the LLM step: a page's text, the structured LLM call, and the checks on its answer;
- `jobposting`: reads the schema.org JobPosting data in a page;
- `sites`: what's different about particular job sites (LinkedIn links, Greenhouse's API, names).

Code outside this package imports from here, not from the modules.
"""

from sendoff_ai.autofill.ai import extraction_model
from sendoff_ai.autofill.suggest import (
    Autofill,
    Structured,
    Suggestion,
    autofill_link,
    autofill_text,
    read_structured,
    suggest,
)

__all__ = [
    'Autofill',
    'Structured',
    'Suggestion',
    'autofill_link',
    'autofill_text',
    'extraction_model',
    'read_structured',
    'suggest',
]
