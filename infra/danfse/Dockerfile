# Gerador oficial de DANFSe (DANFSe em PDF a partir do XML autorizado).
# A tag e o commit são verificados no build (mesmo padrão das calculadoras RTC).
FROM alpine/git:2.49.1 AS fonte
ARG DANFSE_TAG=1.0.0
ARG DANFSE_COMMIT=8d79e6b2f7fad6375340afcb51c85ed370c64a14
RUN git clone --depth 1 --branch "$DANFSE_TAG" https://github.com/ReceitaFederal/calculadora-rtc-gerador-danfse.git /src \
 && test "$(git -C /src rev-parse HEAD)" = "$DANFSE_COMMIT" \
 && rm -rf /src/.git

FROM golang:1.27.1 AS build
WORKDIR /src
COPY --from=fonte /src/ .
# Receita do Dockerfile oficial do repositório: swagger gerado antes do build.
RUN go install github.com/swaggo/swag/cmd/swag@v1.16.6 \
 && /go/bin/swag init -g cmd/danfse/main.go -o ./api/swagger \
 && CGO_ENABLED=0 go build -o /danfse-service ./cmd/danfse

FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata
ENV TZ=America/Sao_Paulo
ENV SERVER_PORT=8080
WORKDIR /app
COPY --from=build /danfse-service ./
EXPOSE 8080
ENTRYPOINT ["./danfse-service"]
