# ---- 1. interface Angular ----
# Images de base épinglées par empreinte (mises à jour proposées par Dependabot).
FROM oven/bun:1.4.5-slim@sha256:b780593f3e10918cbdaec3d5a08d52224b9198069a65eb47812085c2ec007643 AS frontend
WORKDIR /app
COPY frontend/package.json frontend/bun.lock ./
RUN bun install --frozen-lockfile
COPY frontend/ ./
RUN bun run build

# ---- 2. serveur Spring Boot (l'interface compilée est embarquée dans le jar) ----
FROM maven:3.10.0-eclipse-temurin-27@sha256:a83dca2f65c72ace081f55a63231adbd6d88741caa4fdc68f7d5c9e450d1070c AS backend
WORKDIR /app
COPY backend/pom.xml ./
RUN mvn -q -B dependency:go-offline
COPY backend/src ./src
COPY --from=frontend /app/dist/frontend/browser ./src/main/resources/static
RUN mvn -q -B package -DskipTests

# ---- 3. image finale : uniquement Java (la recherche d'offres tourne dans un conteneur à part, voir scraper/) ----
FROM eclipse-temurin:25-jre@sha256:4ed132f6832e9804b123e89a849a7b4502756ae64a4ee08ebab939d9d5d0a9fa
RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends tzdata \
    && rm -rf /var/lib/apt/lists/*
COPY --from=backend /app/target/candidatures.jar /app/candidatures.jar

RUN useradd --system --create-home --uid 10001 app
USER app
WORKDIR /app
ENV TZ=Europe/Paris
EXPOSE 8080
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-jar", "/app/candidatures.jar"]
