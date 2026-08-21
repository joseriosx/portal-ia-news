# ============================================
# Dockerfile — Agentes Python (LangChain + LangGraph)
# Portal de Notícias IA
# ============================================

FROM python:3.11-slim

# Security: run as non-root
RUN groupadd -r appgroup && useradd -r -g appgroup appuser

WORKDIR /app

# Install system dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    g++ \
    libffi-dev \
    && rm -rf /var/lib/apt/lists/*

# Install Python dependencies first (cache layer)
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# Copy source
COPY . .

# Create data directory
RUN mkdir -p /app/data && chown appuser:appgroup /app/data

# USER appuser  # disabled to fix readonly database issue on Windows

# Default command: run the pipeline
CMD ["python", "-m", "src.graph"]
