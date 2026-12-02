# The AI service's Lambda image. Build from ai/:  docker build -t sendoff-ai .
# Same image for every AI Lambda; each one picks its handler with the function's image command.

# Pinned to the uv version that wrote uv.lock; only used to export the locked dependencies.
FROM ghcr.io/astral-sh/uv:0.13.10 AS uv

FROM public.ecr.aws/lambda/python:3.13

# Installed from the lock file, so the image gets exactly the versions the tests ran with.
COPY --from=uv /uv /usr/local/bin/uv
COPY pyproject.toml uv.lock ./
RUN uv export --frozen --no-dev --no-emit-project --no-hashes --output-file requirements.txt \
    && pip install --no-cache-dir --requirement requirements.txt --target "${LAMBDA_TASK_ROOT}" \
    && rm requirements.txt /usr/local/bin/uv

COPY sendoff_ai ${LAMBDA_TASK_ROOT}/sendoff_ai

CMD ["sendoff_ai.lambda_api.handler"]
