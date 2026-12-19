# FieldTwin: сервер (backend) і сторінки (frontend) в одному контейнері. На Cloudflare сторінки роздає сам Cloudflare,
# а контейнер відповідає лише на /api; на Cloud Run чи власному сервері цей образ роздає і те, і те.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    AGROZONE_DATA=/tmp/agrozone-data \
    FIELDTWIN_PUBLIC=1 \
    PORT=8080

WORKDIR /app

COPY backend/requirements.txt backend/requirements-ml.txt backend/
RUN pip install --upgrade pip \
    && pip install -r backend/requirements-ml.txt \
    && groupadd --system app \
    && useradd --system --gid app --create-home app

COPY --chown=app:app backend backend
COPY --chown=app:app frontend/public frontend/public
COPY --chown=app:app docs docs

WORKDIR /app/backend

USER app

EXPOSE 8080

# Cloud Run injects PORT at runtime. One worker is intentional because analyses
# are kept in process memory.
CMD ["sh", "-c", "exec uvicorn app:app --host 0.0.0.0 --port ${PORT:-8080} --workers 1"]
