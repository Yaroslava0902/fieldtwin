# FieldTwin — Cloud Run container
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    AGROZONE_DATA=/tmp/agrozone-data \
    PORT=8080

WORKDIR /app

COPY requirements.txt requirements-ml.txt ./
RUN pip install --upgrade pip \
    && pip install -r requirements-ml.txt \
    && groupadd --system app \
    && useradd --system --gid app --create-home app

COPY --chown=app:app . .

USER app

EXPOSE 8080

# Cloud Run injects PORT at runtime. One worker is intentional because analyses
# are kept in process memory.
CMD ["sh", "-c", "exec uvicorn app:app --host 0.0.0.0 --port ${PORT:-8080} --workers 1"]
