# Entry point of the AI service on AWS Lambda. API Gateway invokes it once per `/ai/*` request, and
# Mangum turns that event into a request for the FastAPI app and the response back, like serverless-http
# does for the Node API. Locally the service runs with uvicorn instead (see README).

from mangum import Mangum

from sendoff_ai.app import app

# Lambda's lifespan events don't map to an ASGI server's, and the app has no startup work.
handler = Mangum(app, lifespan='off')
