# Calculadora RTC - Regime Regular (Receita Federal), versão 1.6.1
# Contexto de build: clone read-only de repos/calculadora-rtc-regime-regular
#   docker build -f app/infra/calc-regime-regular/Dockerfile <caminho>/repos/calculadora-rtc-regime-regular

# ---------- Estágio 1: build do JAR e geração do banco SQLite via Flyway ----------
FROM eclipse-temurin:21-jdk AS build
WORKDIR /src
COPY . .
RUN chmod +x mvnw \
 && ./mvnw clean package -DskipTests --batch-mode \
 && mkdir -p ./calculadora/db \
 && ./mvnw flyway:migrate -Dflyway.configFiles=./flyway/flyway-pro.conf --batch-mode --errors \
 && ls -lah ./calculadora/db/calculadora-pro.db

# ---------- Estágio 2: runtime enxuto ----------
FROM eclipse-temurin:21-jre
WORKDIR /app
# A app procura ./calculadora/db relativo ao diretório de execução (/app).
COPY --from=build /src/target/api-regime-geral.jar /app/api-regime-geral.jar
COPY --from=build /src/calculadora /app/calculadora
EXPOSE 8080
ENV JAVA_OPTS=""
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -Dspring.profiles.active=offline -jar /app/api-regime-geral.jar"]
