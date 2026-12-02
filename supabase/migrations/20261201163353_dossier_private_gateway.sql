-- Private dossier API over PostgREST. The VPS never receives a database login.
begin;
create table dossier.gateway_tokens (
    purpose text primary key check (purpose in ('portal','worker')),
    fingerprint bytea not null unique check (octet_length(fingerprint)=32)
);
alter table dossier.gateway_tokens enable row level security;
revoke all on dossier.gateway_tokens from public, anon, authenticated, service_role, dossier_runtime;

-- The guest API can submit a guess but cannot read the nonce or register a code validator.
alter table dossier.challenges add column gateway_code_hash text check (gateway_code_hash ~ '^[0-9a-f]{64}$');
alter table dossier.shares add column gateway_link_hash bytea check (octet_length(gateway_link_hash)=32);

create function dossier.gateway_auth(kind text) returns void language plpgsql
set search_path = pg_catalog, dossier, pg_temp as $$
declare secret text := nullif(current_setting('request.headers',true),'')::jsonb ->> 'x-dossier-gateway';
begin
    if secret is null or length(secret)<>64 or not exists (
        select from gateway_tokens where purpose=kind and fingerprint=sha256(convert_to(secret,'UTF8'))
    ) then raise sqlstate '42501' using message='Service indisponible.'; end if;
end $$;

create function dossier.gateway_limit(k text, maximum int, seconds int) returns boolean language sql
set search_path = pg_catalog, dossier, pg_temp as $$
    with counted as (
        insert into limits as l values(k,now(),1) on conflict(key) do update set
            n=case when l.started<=now()-make_interval(secs=>seconds) then 1 else l.n+1 end,
            started=case when l.started<=now()-make_interval(secs=>seconds) then now() else l.started end
            where l.n<maximum or l.started<=now()-make_interval(secs=>seconds) returning n
    ) select exists(select from counted)
$$;

create view dossier.gateway_metadata as
select d.id,d.owner_id,d.current_version,v.id as version_id,v.kind,v.title,v.issued,v.expiry,
       v.expiry_mode,v.mime,v.created_at,v.note,v.retired_at,d.created_at as document_created
from dossier.documents d join dossier.versions v on v.doc_id=d.id;
revoke all on dossier.gateway_metadata from public, anon, authenticated, service_role, dossier_runtime;

create function dossier.gateway_overview(u uuid, agreement jsonb) returns jsonb language sql stable
set search_path = pg_catalog, dossier, pg_temp as $$
    select jsonb_build_object(
        'documents',coalesce((select jsonb_agg(to_jsonb(m)-array['owner_id','current_version','retired_at','document_created'] order by m.document_created desc)
            from gateway_metadata m where m.owner_id=u and m.current_version=m.version_id),'[]'),
        'shares',coalesce((select jsonb_agg(to_jsonb(s)-'created_at' order by s.created_at desc) from (
            select t.id,t.email,t.org_id,coalesce(p.name,t.org_name,t.email,'Organisme') as label,t.ends,t.state,t.created_at,
                (select m.state from mail m where m.share_id=t.id and m.kind='invite' order by m.created_at desc limit 1) as mail_state,
                array(select i.doc_id from items i where i.share_id=t.id order by i.doc_id) as docs
            from today_shares t left join partners p on p.id=t.org_id and p.user_id=t.owner_id where t.owner_id=u) s),'[]'),
        'partners',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name) order by p.name) from partners p where p.user_id=u),'[]'),
        'reminders',coalesce((select jsonb_agg(to_jsonb(s) order by s.expiry,s.days_before) from (
            select distinct v.id as version_id,m.days_before,v.title,m.expiry from mail m join versions v on v.id=m.version_id
            join documents d on d.current_version=v.id where m.owner_id=u and m.kind='reminder' and m.expiry=v.expiry
            and m.expiry>=(now() at time zone 'Europe/Paris')::date) s),'[]'),
        'agreement',agreement)
$$;

create function dossier.gateway_upload(u uuid, p jsonb, stage text, receipt jsonb) returns jsonb language plpgsql
set search_path = pg_catalog, dossier, pg_temp as $$
declare doc uuid := (p->>'doc')::uuid; ver uuid := (p->>'request')::uuid; prev uuid := (p->>'previous')::uuid;
    current_id uuid; selected uuid[]; recipients uuid[]; notified uuid[]; sid uuid; skipped int:=0;
    envelope bytea; mine bigint; total bigint;
begin
    if doc is null or ver is null then raise sqlstate 'PT422' using message='Référence incorrecte.'; end if;
    if stage='upload-save' then
        perform pg_advisory_xact_lock(18112026);
        perform pg_advisory_xact_lock(hashtextextended(u::text,0));
    end if;
    if exists(select from versions v join documents d on d.id=v.doc_id where d.owner_id=u and d.id=doc and v.id=ver)
        then return jsonb_build_object('id',doc); end if;
    if receipt->>'accepted_at' is null then raise sqlstate 'PT428' using message='Acceptez l’annexe avant le dépôt.'; end if;
    if stage='upload-check' then
        if not gateway_limit('uploads/'||u,24,3600) then raise sqlstate 'PT429' using message='Limite de dépôts atteinte.'; end if;
        return '{}'::jsonb;
    end if;
    if prev is not null then
        select d.current_version into current_id from documents d where d.id=doc and d.owner_id=u for update;
        if not found then raise sqlstate 'PT404' using message='Pièce indisponible.'; end if;
        recipients:=array(select s.id from today_shares s join items i on i.share_id=s.id where i.doc_id=doc and s.state='active' order by s.id);
        selected:=array(select distinct x::uuid from jsonb_array_elements_text(p->'recipients') x order by 1);
        notified:=array(select distinct x::uuid from jsonb_array_elements_text(p->'notify') x order by 1);
        if current_id<>prev or recipients<>selected or not notified <@ recipients then
            raise sqlstate 'PT409' using message='Le document ou ses destinataires ont changé.'; end if;
    elsif (select count(*) from documents d where d.owner_id=u)>=30 then
        raise sqlstate 'PT409' using message='Limite de 30 documents atteinte.';
    end if;
    envelope:=decode(p->>'envelope','base64');
    if envelope is null or octet_length(envelope) not between 29 and 5242908 then
        raise sqlstate 'PT413' using message='Taille de pièce incorrecte.'; end if;
    select coalesce(sum(octet_length(v.bytes)-28) filter(where d.owner_id=u),0),coalesce(sum(octet_length(v.bytes)-28),0)
        into mine,total from versions v join documents d on d.id=v.doc_id;
    if mine+octet_length(envelope)-28>67108864 or total+octet_length(envelope)-28>536870912 then
        raise sqlstate 'PT409' using message='Quota de stockage atteint.'; end if;
    if prev is null then insert into documents(id,owner_id,current_version) values(doc,u,ver); end if;
    insert into versions(id,doc_id,kind,title,issued,expiry,expiry_mode,note,mime,key_id,bytes)
        values(ver,doc,p->>'kind',p->>'title',(p->>'issued')::date,(p->>'expiry')::date,p->>'expiry_mode',
            p->>'note',p->>'mime',p->>'key_id',envelope);
    if prev is not null then
        update versions set retired_at=now() where id=prev;
        update documents set current_version=ver where id=doc;
        foreach sid in array notified loop
            if gateway_limit('replacement/'||sid,5,86400) then
                insert into mail(kind,owner_id,unique_key,share_id,version_id)
                    values('replacement',u,'replace/'||ver||'/'||sid,sid,ver) on conflict(unique_key) do nothing;
            else skipped:=skipped+1; end if;
        end loop;
    end if;
    return jsonb_build_object('id',doc,'notifications_limited',skipped);
end $$;

create function dossier.gateway_share(u uuid, op text, p jsonb) returns jsonb language plpgsql
set search_path = pg_catalog, dossier, pg_temp as $$
declare sid uuid:=coalesce(p->>'share',p->>'request')::uuid; request_id uuid:=(p->>'request')::uuid;
    target_org uuid:=(p->>'org')::uuid; target_email text:=p->>'email'; org_label text;
    target_key text:=p->>'target_hash'; until_date date:=(p->>'ends')::date;
    local_day date:=(now() at time zone 'Europe/Paris')::date; selected uuid[]; s today_shares%rowtype;
begin
    perform pg_advisory_xact_lock(hashtextextended(u::text,0));
    if op='share' then
        if exists(select from shares t where t.id=sid and t.owner_id=u) then return jsonb_build_object('id',sid); end if;
        selected:=array(select distinct x::uuid from jsonb_array_elements_text(p->'docs') x);
        if cardinality(selected) not between 1 and 30 or exists(
            select from unnest(selected) x where not exists(select from documents d where d.id=x and d.owner_id=u)
        ) then raise sqlstate 'PT422' using message='Sélectionnez des documents de votre dossier.'; end if;
        if target_org is not null then
            select name into org_label from partners where user_id=u and id=target_org;
            if not found or not exists(select from managers m join accounts a on a.id=m.user_id where m.organization_id=target_org)
                then raise sqlstate 'PT404' using message='Organisme indisponible.'; end if;
            target_email:=null;
        else
            if target_email is null or length(target_email)>254 or position('@' in target_email)<2 then
                raise sqlstate 'PT422' using message='Adresse e-mail incorrecte.'; end if;
            until_date:=coalesce(until_date,local_day+30);
        end if;
        if until_date<local_day then raise sqlstate 'PT422' using message='Date de fin incorrecte.'; end if;
        if (select count(*) from today_shares where owner_id=u and state='active')>=100 then
            raise sqlstate 'PT409' using message='Limite de partages atteinte.'; end if;
    else
        select * into s from today_shares where id=sid and owner_id=u;
        if not found then raise sqlstate 'PT404' using message='Partage indisponible.'; end if;
        if op in ('revoke','renew') then
            if op='revoke' then
                update shares set revoked_at=now() where id=sid and revoked_at is null;
                if found then insert into events(owner_id,action,share_id,actor_id) values(u,'revoke',sid,u); end if;
            else
                if s.revoked_at is not null or (s.email is not null and until_date is null) or until_date<local_day then
                    raise sqlstate 'PT422' using message='Durée indisponible.'; end if;
                update shares set ends=until_date where id=sid;
            end if;
            delete from sessions where share_id=sid;
            delete from challenges where share_id=sid;
            return '{}';
        end if;
        if s.state<>'active' then raise sqlstate 'PT404' using message='Partage indisponible.'; end if;
        if op='resend-target' then return jsonb_build_object('target',coalesce(s.email,s.org_id::text)); end if;
        if exists(select from mail where unique_key='resend/'||sid||'/'||request_id) then return '{}'; end if;
        if not gateway_limit('invite/resend/'||sid,1,3600) then raise sqlstate 'PT429' using message='Limite atteinte.'; end if;
    end if;
    if target_key is null or target_key !~ '^[a-f0-9]{64}$' then raise sqlstate 'PT422' using message='Destinataire incorrect.'; end if;
    if not gateway_limit('invite/global',200,86400) or not gateway_limit('invite/user/'||u,20,86400)
        or not gateway_limit('invite/target/'||target_key,15,86400) then raise sqlstate 'PT429' using message='Limite atteinte.'; end if;
    if op='share' then
        insert into shares(id,owner_id,org_id,email,ends,org_name,gateway_link_hash)
            values(sid,u,target_org,target_email,until_date,org_label,
                case when target_email is not null then decode(p->>'link_hash','hex') end);
        insert into items select sid,unnest(selected),u;
        insert into events(owner_id,action,share_id,actor_id) values(u,'share',sid,u);
    end if;
    insert into mail(kind,owner_id,unique_key,share_id)
        values('invite',u,case when op='share' then 'invite/'||sid else 'resend/'||sid||'/'||request_id end,sid) on conflict(unique_key) do nothing;
    return case when op='share' then jsonb_build_object('id',sid) else '{}'::jsonb end;
end $$;

create function dossier.gateway_read(u uuid, op text, p jsonb, guest boolean) returns jsonb language plpgsql
set search_path = pg_catalog, dossier, pg_temp as $$
declare sid uuid; owner_id_ uuid; org uuid:=(p->>'org')::uuid; doc uuid:=(p->>'doc')::uuid;
    ver uuid:=(p->>'version')::uuid; content jsonb;
begin
    if op='inbox' then
        if not exists(select from managers where user_id=u and organization_id=org)
            then raise sqlstate 'PT404' using message='Organisme indisponible.'; end if;
        return coalesce((select jsonb_agg(to_jsonb(r) order by r.trainer) from (
            select s.id,s.ends,count(i.doc_id) as count,coalesce(nullif(trim(concat_ws(' ',t.first_name,t.last_name)),''),'Formateur') as trainer
            from today_shares s join items i on i.share_id=s.id left join trainer_labels t on t.user_id=s.owner_id
            where s.org_id=org and s.state='active' group by s.id,s.ends,t.first_name,t.last_name) r),'[]'::jsonb);
    end if;
    if guest then
        select s.id,s.owner_id into sid,owner_id_ from today_shares s join sessions t on t.share_id=s.id
          where t.digest=p->>'session_hash' and t.expires>now() and s.state='active' and s.email is not null;
    elsif op='contents' or p->>'share' is not null then
        select s.id,s.owner_id into sid,owner_id_ from today_shares s join managers m on m.organization_id=s.org_id
          where s.id=(p->>'share')::uuid and s.org_id=org and m.user_id=u and s.state='active';
    else owner_id_:=u;
    end if;
    if owner_id_ is null then raise sqlstate 'PT404' using message='Accès indisponible.'; end if;
    if op in ('contents','guest-list') then
        return coalesce((select jsonb_agg(to_jsonb(m)-array['owner_id','current_version','retired_at','document_created','note'] order by m.title)
            from items i join gateway_metadata m on m.id=i.doc_id and m.current_version=m.version_id where i.share_id=sid),'[]'::jsonb);
    end if;
    select case when op in ('file-confirm','guest-file-confirm') then '{}'::jsonb
        else jsonb_build_object('key_id',v.key_id,'envelope',replace(encode(v.bytes,'base64'),chr(10),''),'mime',v.mime) end
      into content from documents d join versions v on v.doc_id=d.id
      where d.id=doc and d.owner_id=owner_id_ and v.id=ver
        and (sid is null or (v.id=d.current_version and exists(select from items i where i.share_id=sid and i.doc_id=d.id)));
    if not found then raise sqlstate 'PT404' using message='Pièce indisponible.'; end if;
    if op in ('file-confirm','guest-file-confirm') then
        insert into events(owner_id,action,share_id,doc_id,actor_id)
            values(owner_id_,case when p->>'download'='true' then 'download' else 'consult' end,sid,doc,u);
    end if;
    return content;
end $$;

create function public.clementplane_dossier_portal(operation text, payload jsonb) returns jsonb language plpgsql security definer
set search_path = pg_catalog, dossier, pg_temp as $$
declare claims jsonb:=nullif(current_setting('request.jwt.claims',true),'')::jsonb;
    u uuid:=(claims->>'sub')::uuid; admin_ boolean; hash_ text:=payload->>'agreement'; accepted timestamptz; receipt jsonb;
    doc uuid; ver uuid;
begin
    perform gateway_auth('portal');
    select platform_admin into admin_ from logins where user_id=u and id=(claims->>'session_id')::uuid;
    if not found then raise sqlstate 'PT404' using message='Session indisponible.'; end if;
    if admin_ and coalesce(claims->>'aal','')<>'aal2' then raise sqlstate 'PT403' using message='Second facteur requis.'; end if;
    if operation in ('inbox','contents','file','file-confirm') then return gateway_read(u,operation,payload,false); end if;
    if not exists(select from trainer_accounts where user_id=u) then raise sqlstate 'PT404' using message='Accès indisponible.'; end if;
    if operation in ('overview','accept-agreement','upload-check','upload-save') then
        if hash_ !~ '^[a-f0-9]{64}$' then hash_:=null; end if;
        if operation='accept-agreement' then
            if hash_ is null or payload->>'sha256' is distinct from hash_ or payload->'accepted' is distinct from 'true'::jsonb
                then raise sqlstate 'PT409' using message='L’annexe a changé. Actualisez le dossier.'; end if;
            insert into agreement_acceptances(user_id,document_sha256) values(u,hash_) on conflict do nothing;
        end if;
        select accepted_at into accepted from agreement_acceptances where user_id=u and document_sha256=hash_;
        receipt:=jsonb_build_object('sha256',hash_,'accepted_at',accepted);
        if operation='overview' then return gateway_overview(u,receipt); end if;
        if operation='accept-agreement' then return receipt; end if;
        return gateway_upload(u,payload,operation,receipt);
    elsif operation in ('share','resend','resend-target','revoke','renew') then
        return gateway_share(u,operation,payload);
    elsif operation in ('history','edit-check','edit','delete') then
        doc:=(payload->>'doc')::uuid;
        perform pg_advisory_xact_lock(hashtextextended(u::text,0));
        select current_version into ver from documents where id=doc and owner_id=u;
        if not found then raise sqlstate 'PT404' using message='Pièce indisponible.'; end if;
        if operation='history' then
            return coalesce((select jsonb_agg(to_jsonb(m)-array['id','owner_id','current_version','retired_at','document_created'] order by m.retired_at desc)
                from gateway_metadata m where m.id=doc and m.retired_at is not null),'[]'::jsonb);
        end if;
        if ver is distinct from (payload->>'previous')::uuid then raise sqlstate 'PT409' using message='La version a changé.'; end if;
        if operation='edit-check' then return '{}'; end if;
        if operation='delete' then
            delete from documents where id=doc;
            update shares s set revoked_at=now() where owner_id=u and revoked_at is null and not exists(select from items where share_id=s.id);
        else
            update versions set expiry_set_on=case when expiry is distinct from (payload->>'expiry')::date then (now() at time zone 'Europe/Paris')::date else expiry_set_on end,
                kind=payload->>'kind',title=payload->>'title',issued=(payload->>'issued')::date,expiry=(payload->>'expiry')::date,
                expiry_mode=payload->>'expiry_mode',note=payload->>'note' where id=ver;
        end if;
        return '{}';
    end if;
    raise sqlstate 'PT404' using message='Opération indisponible.';
end $$;

create function public.clementplane_dossier_guest(operation text, payload jsonb) returns jsonb language plpgsql security definer
set search_path = pg_catalog, dossier, pg_temp as $$
declare sid uuid; s today_shares%rowtype; nonce_ uuid; valid_guess boolean; hash_ text:=payload->>'session_hash';
begin
    perform gateway_auth('portal');
    if operation='health' then return '{"scope":"portal"}'; end if;
    if operation in ('guest-list','guest-file','guest-file-confirm','guest-close') then
        if hash_ is null or hash_ !~ '^[a-f0-9]{64}$' then raise sqlstate 'PT403' using message='Session indisponible.'; end if;
        if operation='guest-close' then delete from sessions where digest=hash_; return '{}'; end if;
        return gateway_read(null,operation,payload,true);
    end if;
    if operation not in ('request-code','verify-code') or operation is null then
        raise sqlstate 'PT404' using message='Opération indisponible.'; end if;
    sid:=(payload->>'share')::uuid;
    select t.* into s from today_shares t join shares base on base.id=t.id
     where t.id=sid and t.email is not null and t.state='active'
       and base.gateway_link_hash=sha256(convert_to(payload->>'link','UTF8'));
    if not found then raise sqlstate 'PT404' using message='Invitation indisponible.'; end if;
    if operation='request-code' then
        if not gateway_limit('otp/cooldown/'||sid,1,60) or not gateway_limit('otp/hour/'||sid,3,3600)
           or not gateway_limit('otp/gateway-box/'||encode(sha256(convert_to(s.email,'UTF8')),'hex'),8,86400) then raise sqlstate 'PT429' using message='Limite atteinte.'; end if;
        nonce_:=gen_random_uuid();
        insert into challenges(share_id,nonce,expires) values(sid,nonce_,now()+interval '10 minutes')
            on conflict(share_id) do update set nonce=excluded.nonce,expires=excluded.expires,attempts=0,gateway_code_hash=null;
        insert into mail(kind,owner_id,unique_key,share_id,challenge) values('code',s.owner_id,'code/'||nonce_,sid,nonce_);
        return '{"status":"queued"}';
    end if;
    if not gateway_limit('otp/verify/'||sid,15,3600) then raise sqlstate 'PT429' using message='Limite atteinte.'; end if;
    update challenges set attempts=attempts+1 where share_id=sid and expires>now() and attempts<5
        returning (gateway_code_hash is not null and gateway_code_hash=payload->>'guess') into valid_guess;
    -- Return a refusal as data so the transaction commits the failed attempt.
    if valid_guess is not true then return 'false'; end if;
    if hash_ is null or hash_ !~ '^[a-f0-9]{64}$' then raise sqlstate 'PT422' using message='Session incorrecte.'; end if;
    delete from challenges where share_id=sid;
    insert into sessions(digest,share_id,expires) values(hash_,sid,now()+interval '20 minutes');
    return 'true';
end $$;

create function public.clementplane_dossier_worker(operation text, payload jsonb) returns jsonb language plpgsql security definer
set search_path = pg_catalog, dossier, pg_temp as $$
declare j mail%rowtype; s today_shares%rowtype; beneficiary text; local_day date:=(now() at time zone 'Europe/Paris')::date;
    result text:=payload->>'outcome'; job uuid:=(payload->>'job')::uuid;
begin
    perform gateway_auth('worker');
    if operation='health' then return '{"scope":"worker"}'; end if;
    if operation='maintain' then
        delete from versions where retired_at<=now()-interval '30 days';
        delete from events where at<=now()-interval '180 days';
        delete from sessions where expires<=now();
        delete from challenges where expires<=now();
        delete from limits where started<now()-interval '2 days';
        delete from mail where created_at<now()-interval '30 days';
        delete from shares where revoked_at<now()-interval '30 days' or ends<local_day-30;
        insert into mail(unique_key,owner_id,version_id,kind,expiry,days_before)
            select concat('reminder/',v.id,'/',v.expiry,'/',k.days),d.owner_id,v.id,'reminder',v.expiry,k.days
            from versions v join documents d on d.current_version=v.id
            cross join lateral (select case when v.expiry-local_day<=7 then 7 else 30 end as days) k
            where v.expiry between local_day+1 and local_day+30 and v.expiry_set_on<=v.expiry-k.days on conflict(unique_key) do nothing;
        return '{}';
    elsif operation='legacy-links' then
        return coalesce((select jsonb_agg(x.id) from (select base.id from shares base join today_shares t on t.id=base.id
            where base.email is not null and base.gateway_link_hash is null and t.state='active' order by base.id limit 100) x),'[]'::jsonb);
    elsif operation='bind-link' then
        update shares set gateway_link_hash=decode(payload->>'link_hash','hex')
            where id=(payload->>'share')::uuid and email is not null and gateway_link_hash is null;
        return '{}';
    elsif operation='legacy-codes' then
        return coalesce((select jsonb_agg(to_jsonb(x)) from (select c.share_id,c.nonce from challenges c
            join today_shares t on t.id=c.share_id where c.gateway_code_hash is null and c.expires>now() and c.attempts<5 and t.state='active'
            order by c.share_id limit 100) x),'[]'::jsonb);
    elsif operation='bind-code' then
        update challenges set gateway_code_hash=payload->>'code_hash'
            where share_id=(payload->>'share')::uuid and nonce=(payload->>'nonce')::uuid and expires>now() and gateway_code_hash is null;
        return '{}';
    elsif operation='claim' then
        update mail set state='sending',attempts=attempts+1 where id=(select m.id from mail m
            where m.state in ('queued','retry') and m.due<=now() order by m.due for update skip locked limit 1) returning * into j;
        if not found then return 'null'; end if;
        return jsonb_build_object('id',j.id,'attempts',j.attempts);
    elsif operation not in ('prepare','finish') or operation is null then raise sqlstate 'PT404' using message='Opération indisponible.';
    end if;
    select * into j from mail where id=job and state='sending';
    if not found then return 'null'; end if;
    if operation='finish' then
        if result is null or result not in ('accepted','held','failed','retry','unknown','cancelled') then raise sqlstate 'PT422' using message='Résultat inconnu.'; end if;
        if result='retry' and j.attempts>=4 then result:='failed'; end if;
        update mail set state=result,due=now()+make_interval(mins=>power(2,least(j.attempts,4))::int) where id=job and state='sending';
        return '{}';
    end if;
    if j.kind='reminder' then
        select a.email into beneficiary from versions v join documents d on d.current_version=v.id join accounts a on a.id=d.owner_id
        where v.id=j.version_id and v.expiry=j.expiry and v.expiry-local_day between (case when j.days_before=7 then 1 else 8 end) and j.days_before
          and v.expiry_set_on<=v.expiry-j.days_before;
    else
        select * into s from today_shares where id=j.share_id and state='active';
        if not found then return 'null'; end if;
        if j.kind='replacement' and not exists(select from items i join documents d on d.id=i.doc_id
            where i.share_id=s.id and d.current_version=j.version_id) then return 'null'; end if;
        if j.kind='code' and not exists(select from challenges c where c.share_id=s.id and c.nonce=j.challenge and c.expires>now() and c.attempts<5)
            then return 'null'; end if;
        beneficiary:=s.email;
        if beneficiary is null then select a.email into beneficiary from managers m join accounts a on a.id=m.user_id
            where m.organization_id=s.org_id order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end,m.user_id limit 1; end if;
    end if;
    if beneficiary is null then return 'null'; end if;
    return jsonb_build_object('kind',j.kind,'email',beneficiary,'guest',s.email is not null,'share',j.share_id,'nonce',j.challenge,'expiry',j.expiry);
end $$;

revoke all on function dossier.gateway_auth(text), dossier.gateway_limit(text,int,int), dossier.gateway_overview(uuid,jsonb),
    dossier.gateway_upload(uuid,jsonb,text,jsonb), dossier.gateway_share(uuid,text,jsonb), dossier.gateway_read(uuid,text,jsonb,boolean)
    from public, anon, authenticated, service_role, dossier_runtime;
revoke all on function public.clementplane_dossier_portal(text,jsonb),public.clementplane_dossier_guest(text,jsonb),
    public.clementplane_dossier_worker(text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.clementplane_dossier_portal(text,jsonb) to authenticated;
grant execute on function public.clementplane_dossier_guest(text,jsonb),public.clementplane_dossier_worker(text,jsonb) to anon;
notify pgrst,'reload schema';
commit;
