-- Local and CI database bootstrap. Development-only placeholder passwords; real values come from secrets.
CREATE ROLE credx_migrator LOGIN PASSWORD 'migrator_local_only';
CREATE ROLE credx_app LOGIN PASSWORD 'app_local_only' NOSUPERUSER NOBYPASSRLS;
-- The worker's own role (finish run, task 7): relay, consumer and retention only. Migration 20261227000004 grants it.
CREATE ROLE credx_worker LOGIN PASSWORD 'worker_local_only' NOSUPERUSER NOBYPASSRLS;
CREATE DATABASE credx OWNER credx_migrator;
CREATE DATABASE credx_test OWNER credx_migrator;
\c credx
CREATE EXTENSION IF NOT EXISTS citext;
GRANT USAGE ON SCHEMA public TO credx_app, credx_worker;
\c credx_test
CREATE EXTENSION IF NOT EXISTS citext;
GRANT USAGE ON SCHEMA public TO credx_app, credx_worker;
