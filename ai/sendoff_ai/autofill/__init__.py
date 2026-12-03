"""Autofill: suggested values for a new application, from a job link.

Step by step, cheapest first:
1. the site's public API, for the few sites that have one and no page data (Greenhouse);
2. the JobPosting data embedded in the page (most sites), else the page's own markup for a few (LinkedIn's
   job card); no LLM;
3. the page's text through the LLM, when neither gave enough (added next).

The modules inside:
- `suggest`: reads a link and turns what it found into the form's values;
- `jobposting`: reads the schema.org JobPosting data in a page;
- `sites`: what's different about particular job sites (LinkedIn links, Greenhouse's API, names).

Code outside this package imports from here, not from the modules.
"""

from sendoff_ai.autofill.suggest import Structured, Suggestion, read_structured, suggest

__all__ = ['Structured', 'Suggestion', 'read_structured', 'suggest']
