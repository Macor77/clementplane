"""Synthetic actors for the loopback-only before/after policy rehearsal."""
from uuid import uuid4

from psycopg import sql


ACTORS = ("owner", "manager", "viewer", "suspended", "other", "alex", "sam", "admin")


def seed(conn):
    # Distinct primary keys catch mistaken joins between the two generations
    # of tables, and between user, membership and trainer identifiers.
    labels = """org_a org_b alex_card sam_card job_a job_b hist_a hist_b hist_guest
        avail_a avail_b support_a support_b support_public
        old_a old_b private_a private_b personal_b linked_b public_a"""
    ids = {key: uuid4() for key in (*ACTORS, *labels.split())}
    stmt = sql.SQL("""
        insert into auth.users(id) values {actors};
        insert into cp_rehearsal.platform_admins(user_id) values ({admin});
        insert into cp_rehearsal.organizations(id,name,slug) values
            ({org_a},'Organisme A','org-a'), ({org_b},'Organisme B','org-b');
        insert into cp_rehearsal.organization_members(organization_id,user_id,role,status) values
            ({org_a},{owner},'owner','active'), ({org_a},{manager},'manager','active'),
            ({org_a},{viewer},'viewer','active'), ({org_a},{suspended},'manager','suspended'),
            ({org_b},{other},'owner','active');
        insert into cp_rehearsal.trainers(id,user_id,prenom,nom) values
            ({alex_card},{alex},'Alex','Exemple'), ({sam_card},{sam},'Sam','Exemple');
        insert into cp_rehearsal.organization_trainers(organization_id,trainer_id) values
            ({org_a},{alex_card}), ({org_b},{sam_card});
        insert into cp_rehearsal.missions(id,organization_id,lieu) values
            ({job_a},{org_a},'Ville A'), ({job_b},{org_b},'Ville B');
        insert into cp_rehearsal.mission_trainer_history(id,mission_id,trainer_id,action,actor_type) values
            ({hist_a},{job_a},{alex_card},'assigned','system'),
            ({hist_b},{job_b},{sam_card},'assigned','system'),
            ({hist_guest},{job_b},{alex_card},'accepted','system');
        insert into cp_rehearsal.trainer_availability_history(id,trainer_id,day) values
            ({avail_a},{alex_card},current_date), ({avail_b},{sam_card},current_date);
        insert into cp_rehearsal.support_requests
            (id,requester_user_id,requester_email,audience,category,category_key,requester_profile,message)
            select item,actor,'test@example.invalid',audience,'Compte','account_question','other','Demande fictive'
            from (values ({support_a},{alex},'trainer'),({support_b},{sam},'trainer'),
                         ({support_public},null,'public')) f(item,actor,audience);

        insert into cp_rehearsal.organismes(id,name,owner_id) values
            ({old_a},'Organisme historique A',{owner}), ({old_b},'Organisme historique B',{other});
        insert into cp_rehearsal.formateurs
            (id,profile_id,created_by_organisme_id,visibility,first_name,last_name) values
            ({personal_b},{alex},{old_b},'private','Alex','Exemple'),
            ({private_a},null,{old_a},'private','Privé A','Exemple'),
            ({private_b},null,{old_b},'private','Privé B','Exemple'),
            ({linked_b},null,{old_b},'private','Lié','Exemple'),
            ({public_a},null,{old_a},'public','Public','Exemple');
        insert into cp_rehearsal.organisme_formateurs(organisme_id,formateur_id) values
            ({old_a},{linked_b}), ({old_b},{private_b});
    """).format(actors=sql.SQL(",").join(sql.SQL("({})").format(sql.Literal(ids[key])) for key in ACTORS),
                **{key: sql.Literal(value) for key, value in ids.items()})
    conn.execute(stmt, prepare=False)
    return ids
