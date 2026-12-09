# Service de recherche d'offres : conteneur à part, sans secret ni accès à la base.
FROM python:3.13-slim@sha256:168d3a5d10f2152f8e8d77b6843ac82c22a846cfefeef7afdf9aa630404e82a7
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
