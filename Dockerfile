FROM python:3.13-slim
WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright RESUME_PUBLIC_DIR=/app/web-dist
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
RUN python -m playwright install --with-deps --only-shell chromium && rm -rf /var/lib/apt/lists/*
RUN apt-get update && apt-get install -y --no-install-recommends nodejs && rm -rf /var/lib/apt/lists/*
COPY recommendation-runtime recommendation-runtime
COPY app app
COPY static static
COPY data data
COPY web-dist web-dist
COPY Website/resume-service/*.py Website/resume-service/
RUN chmod -R a+rX /app/web-dist /app/data /app/static /app/recommendation-runtime /app/Website/resume-service
RUN useradd --system --uid 10001 appuser && mkdir -p /app/resume-data && chown appuser /app/resume-data
USER appuser
EXPOSE 8000
CMD ["uvicorn","app.main:app","--host","0.0.0.0","--port","8000"]
