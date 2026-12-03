-- Directory identity for authorized OF shares. Existing shares and pending notices resolve at read time.
begin;

create or replace view dossier.trainer_labels as
select distinct on (user_id) user_id, prenom as first_name, nom as last_name, id as trainer_id
from public.trainers where user_id is not null order by user_id,id;

-- Called after the application's manager check, using the same scope as the ordinary inbox.
-- Keep unfiltered inboxes lightweight. Return only recipient-visible metadata in a trainer's document list.
create function dossier.received_shares(org uuid, filter_trainer uuid) returns jsonb language sql stable
set search_path = pg_catalog, dossier, pg_temp as $$
    with received as (
        select s.id,s.ends,count(i.doc_id) as count,t.trainer_id,
            coalesce(nullif(trim(concat_ws(' ',t.first_name,t.last_name)),''),'Formateur') as trainer
        from today_shares s join items i on i.share_id=s.id left join trainer_labels t on t.user_id=s.owner_id
        where s.org_id=org and s.state='active' and (filter_trainer is null or t.trainer_id=filter_trainer)
        group by s.id,s.ends,t.trainer_id,t.first_name,t.last_name
    )
    select coalesce(jsonb_agg(to_jsonb(r) || case when filter_trainer is null then '{}'::jsonb
        else jsonb_build_object('documents', (
            select jsonb_agg(to_jsonb(doc) order by doc.title,doc.id) from (
                select d.id,v.id as version_id,v.kind,v.title,v.issued,v.expiry,v.expiry_mode,v.mime,v.created_at
                from items i join documents d on d.id=i.doc_id join versions v on v.id=d.current_version
                where i.share_id=r.id
            ) doc
        )) end order by r.trainer,r.id),'[]'::jsonb)
    from received r
$$;
revoke all on function dossier.received_shares(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function dossier.received_shares(uuid,uuid) to dossier_runtime;

create or replace function dossier.gateway_read(u uuid, op text, p jsonb, guest boolean) returns jsonb language plpgsql
set search_path = pg_catalog, dossier, pg_temp as $$
declare sid uuid; owner_id_ uuid; org uuid:=(p->>'org')::uuid; doc uuid:=(p->>'doc')::uuid;
    ver uuid:=(p->>'version')::uuid; content jsonb;
begin
    if op='inbox' then
        if not exists(select from managers where user_id=u and organization_id=org)
            then raise sqlstate 'PT404' using message='Organisme indisponible.'; end if;
        return received_shares(org,(p->>'trainer_id')::uuid);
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

create or replace function public.clementplane_dossier_worker(operation text, payload jsonb) returns jsonb language plpgsql security definer
set search_path = pg_catalog, dossier, pg_temp as $$
declare j mail%rowtype; s today_shares%rowtype; beneficiary text; local_day date:=(now() at time zone 'Europe/Paris')::date;
    result text:=payload->>'outcome'; job uuid:=(payload->>'job')::uuid; sender jsonb:='{}';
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
    if j.kind in ('invite','replacement') then
        select jsonb_build_object('trainer_name', nullif(trim(concat_ws(' ', t.first_name, t.last_name)),''))
            || case when s.org_id is null then '{}'::jsonb else jsonb_build_object('org_id',s.org_id,'trainer_id',t.trainer_id) end
            into sender from trainer_labels t where t.user_id=s.owner_id;
        -- A share can outlive a removed trainer profile.
        if not found then
            sender:=case when s.org_id is null then '{}'::jsonb else jsonb_build_object('org_id',s.org_id) end;
        end if;
    end if;
    return jsonb_build_object('kind',j.kind,'email',beneficiary,'guest',s.email is not null,'share',j.share_id,'nonce',j.challenge,'expiry',j.expiry) || sender;
end $$;

notify pgrst,'reload schema';
commit;
