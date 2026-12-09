# Build from the repository root. No deployment is triggered by this file.
FROM python:3.13-slim-bookworm
COPY --from=ghcr.io/astral-sh/uv:0.12.11 /uv /usr/local/bin/uv
ENV UV_LINK_MODE=copy PLAYWRIGHT_BROWSERS_PATH=/opt/playwright PYTHONUNBUFFERED=1
WORKDIR /app/Website/resume-service
COPY Website/resume-service/pyproject.toml Website/resume-service/uv.lock ./
RUN uv sync --locked --no-dev && uv run --no-sync playwright install --with-deps chromium
COPY Website/resume-service/*.py ./
COPY Website/resume-service/certs/ ./certs/
COPY Website/public/resume-layout.js Website/public/resume-layout.css /app/Website/public/
COPY Website/public/fonts/resume/ /app/Website/public/fonts/resume/
# The resume CJK font is served as the same WOFF2 subsets the website uses.
COPY Website/public/fonts/career/ /app/Website/public/fonts/career/
RUN useradd --create-home --uid 10001 resume
USER resume
ENV RESUME_MODE=production RESUME_DATA_DIR=/tmp/resume-runtime
EXPOSE 8766
CMD ["sh", "-c", "exec uv run --no-sync uvicorn app:app --host 0.0.0.0 --port ${PORT:-8766} --workers 1"]
