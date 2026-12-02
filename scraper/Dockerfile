# Service de recherche d'offres : conteneur à part, sans secret ni accès à la base.
FROM python:3.15-slim@sha256:08a4c22c92b79ec821a7ad49768480039ee5b7accac3955228e75366e30abc8e
WORKDIR /app
COPY requirements.txt ./
# versions figées avec leurs empreintes : un paquet modifié en amont est refusé à l'installation
RUN pip install --no-cache-dir --require-hashes -r requirements.txt
COPY . ./
RUN useradd --system --uid 10002 scraper
USER scraper
ENV HOME=/tmp PYTHONDONTWRITEBYTECODE=1
EXPOSE 8000
CMD ["python", "-u", "server.py"]
