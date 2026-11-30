"""Verify the document service's configured connection without reading any user rows."""
import sys

from core import database


def check(db):
    row = db.execute("""
        SELECT
            current_user = 'clementplane_dossier_service'
                AND session_user = current_user AS identite_service,
            r.rolcanlogin AND r.rolinherit AND NOT (r.rolsuper OR r.rolcreaterole
                OR r.rolcreatedb OR r.rolreplication OR r.rolbypassrls) AS connexion_limitee,
            pg_has_role(r.oid, 'dossier_runtime', 'USAGE') AND NOT EXISTS (
                SELECT FROM pg_auth_members m
                WHERE m.member=r.oid AND (m.roleid <> 'dossier_runtime'::regrole OR m.admin_option)
            ) AS role_documentaire,
            has_schema_privilege(r.oid, 'dossier', 'USAGE')
                AND NOT has_schema_privilege(r.oid, 'dossier', 'CREATE') AS schema_prive,
            has_table_privilege(r.oid, 'dossier.versions', 'SELECT')
                AND has_table_privilege(r.oid, 'dossier.versions', 'INSERT')
                AND has_column_privilege(r.oid, 'dossier.agreement_acceptances',
                                         'document_sha256', 'INSERT') AS pieces_et_accords,
            NOT EXISTS (
                SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                WHERE (n.nspname='public' OR (n.nspname='auth' AND c.relname IN ('users','sessions')))
                  AND c.relkind IN ('r','p','v','m','f')
                  AND (has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')
                       OR has_table_privilege(r.oid, c.oid, 'DELETE,TRUNCATE,TRIGGER'))
            ) AS tables_metier_et_auth_privees
        FROM pg_roles r WHERE r.rolname=current_user
    """).fetchone()
    return [name for name, valid in row.items() if not valid]


if __name__ == "__main__":
    try:
        with database() as connection:
            failures = check(connection)
    except Exception:
        # Connection errors may contain DSN fields. Keep diagnostics free of credentials.
        sys.exit("Contrôle indisponible. Vérifiez la connexion, le certificat et le schéma documentaire.")
    if failures:
        sys.exit("Contrôles refusés : " + ", ".join(failures))
    print("Connexion du service vérifiée. Identité, rôle documentaire et accès Auth contrôlés.")
