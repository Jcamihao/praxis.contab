# Calculadora oficial 1.7.2. A tag e o commit são verificados no build.
FROM alpine/git:2.49.1 AS fonte
ARG RTC_TAG=1.7.2
ARG RTC_COMMIT=39363aa84103c6d58f7e8e76acb2f592691ec382
RUN git clone --depth 1 --branch "$RTC_TAG" https://github.com/ReceitaFederal/calculadora-rtc-regime-regular.git /src \
 && test "$(git -C /src rev-parse HEAD)" = "$RTC_COMMIT" \
 && rm -rf /src/.git

FROM maven:3.9-eclipse-temurin-25 AS build
WORKDIR /src
COPY --from=fonte /src/ .
RUN mvn clean package -DskipTests --batch-mode \
 && mkdir -p ./calculadora/db \
 && mvn flyway:migrate -Dflyway.configFiles=./flyway/flyway-pro.conf --batch-mode --errors \
 && test -f ./calculadora/db/calculadora-pro.db

FROM eclipse-temurin:25-jre
WORKDIR /app
COPY --from=build /src/target/api-regime-geral.jar /app/api-regime-geral.jar
COPY --from=build /src/calculadora /app/calculadora
EXPOSE 8080
ENV JAVA_OPTS=""
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -Dspring.profiles.active=offline -jar /app/api-regime-geral.jar"]
