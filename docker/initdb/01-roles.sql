-- SO DESENVOLVIMENTO: senhas fixas e publicas. Em producao use outras credenciais.
-- Executado pelo postgres:16-alpine no 1o start (docker-entrypoint-initdb.d).
-- praxis_owner: dono do banco e das tabelas (migrations). praxis_app: usado pela API, sujeito a RLS.
CREATE ROLE praxis_owner LOGIN PASSWORD 'praxis_owner' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE praxis_app LOGIN PASSWORD 'praxis_app' NOSUPERUSER NOBYPASSRLS;
CREATE DATABASE praxis_contab OWNER praxis_owner;
GRANT CONNECT ON DATABASE praxis_contab TO praxis_app;
