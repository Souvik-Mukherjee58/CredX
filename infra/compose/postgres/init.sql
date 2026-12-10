-- Local and CI database bootstrap. Development-only placeholder passwords; real values come from secrets.
CREATE ROLE credx_migrator LOGIN PASSWORD 'migrator_local_only';
CREATE ROLE credx_app LOGIN PASSWORD 'app_local_only' NOSUPERUSER NOBYPASSRLS;
CREATE DATABASE credx OWNER credx_migrator;
CREATE DATABASE credx_test OWNER credx_migrator;
\c credx
CREATE EXTENSION IF NOT EXISTS citext;
GRANT USAGE ON SCHEMA public TO credx_app;
\c credx_test
CREATE EXTENSION IF NOT EXISTS citext;
GRANT USAGE ON SCHEMA public TO credx_app;
