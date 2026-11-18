# Calculadora RTC - Simples Nacional (Receita Federal), versão 0.0.6
# Contexto de build: clone read-only de repos/calculadora-rtc-simples-nacional
# Contexto nomeado "flyway-src": clone read-only de repos/calculadora-rtc-regime-regular
# (fonte dos scripts Flyway, o mesmo caminho que o CI do próprio repo usa para gerar o banco)
#
#   docker build \
#     --build-context flyway-src=<caminho>/repos/calculadora-rtc-regime-regular \
#     -f app/infra/calc-simples-nacional/Dockerfile \
#     <caminho>/repos/calculadora-rtc-simples-nacional
#
# Sem DB_DOWNLOAD_URL: o banco é gerado no build. Se o arquivo já existir, o download é pulado.

# ---------- Estágio 1: build do JAR e geração do banco SQLite via Flyway ----------
FROM eclipse-temurin:21-jdk AS build
WORKDIR /src
COPY . .
COPY --from=flyway-src flyway ./flyway
RUN chmod +x mvnw \
 && ./mvnw clean package -DskipTests --batch-mode \
 && mkdir -p ./calculadora/db \
 && ./mvnw flyway:migrate -Dflyway.configFiles=./flyway/flyway-pro.conf --batch-mode --errors \
 && ls -lah ./calculadora/db/calculadora-pro.db

# ---------- Estágio 2: runtime enxuto ----------
FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /src/target/api-simples-nacional.jar /app/api-simples-nacional.jar
COPY --from=build /src/calculadora /app/calculadora
EXPOSE 8082
ENV JAVA_OPTS=""
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -Dspring.profiles.active=offline -jar /app/api-simples-nacional.jar"]
