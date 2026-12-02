-- Preparation only. Activation and credential delivery are separate operations.
BEGIN;
CREATE ROLE clementplane_dossier_service NOLOGIN INHERIT NOSUPERUSER
    NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
GRANT dossier_runtime TO clementplane_dossier_service;
COMMIT;
