import os

# Importing `sendoff_ai.app` builds the app from the environment and a local `.env`. Real environment variables
# win over `.env`, so these keep the tests independent of the developer's own setup. No test calls Groq or Cognito.
os.environ.update({'ENV': 'test', 'AUTH_MODE': 'dev', 'LLM_PROVIDER': 'groq', 'LLM_API_KEY': 'gsk_test'})
