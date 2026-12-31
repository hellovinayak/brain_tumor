# NeuroSeg: one container runs the whole app (frontend + API + model).
# Works on Hugging Face Spaces (Docker, port 7860), Render, Railway, Fly.io or any VPS.

# 1. Build the frontend
FROM node:20-slim AS web
WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# 2. Python API + model (CPU build of PyTorch keeps the image small)
FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
RUN useradd -m -u 1000 app
WORKDIR /app
COPY backend/requirements.txt backend/requirements.txt
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch==2.8.0 \
 && pip install -r backend/requirements.txt
COPY scripts scripts
RUN python scripts/download_weights.py && (python scripts/download_sample.py || echo "sample download skipped")
COPY backend backend
COPY --from=web /web/dist frontend/dist
RUN mkdir -p /tmp/neuroseg && chown -R app /app /tmp/neuroseg
USER app

ENV PORT=7860 DATA_DIR=/tmp/neuroseg MAX_QUEUE=5
EXPOSE 7860
WORKDIR /app/backend
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]
