-- Private deletion queue. Object keys stay available until R2 confirms removal.
do $$ begin
  if not exists(select 1 from pg_roles where rolname='model_purge') then
    create role model_purge nologin;
  end if;
end $$;
grant model_purge to postgres;
grant usage on schema model_private to model_purge;

create table model_private.purge_requests (
  id uuid primary key default gen_random_uuid(), owner_id uuid, document_id uuid,
  scope text not null check(scope in ('document','account')),
  state text not null default 'pending' check(state in ('pending','purging','completed')),
  cursor uuid, inventory_complete boolean not null default false,
  last_error_code text, requested_at timestamptz not null default now(),
  completed_at timestamptz,
  check((scope='document' and owner_id is not null and document_id is not null)
    or (scope='account' and owner_id is not null and document_id is null))
);
create unique index purge_document_open on model_private.purge_requests(document_id)
  where scope='document' and state<>'completed';
create unique index purge_account_open on model_private.purge_requests(owner_id)
  where scope='account' and state<>'completed';
create index purge_pending on model_private.purge_requests(state,requested_at,id)
  where state<>'completed';
create table model_private.purge_objects (
  request_id uuid not null references model_private.purge_requests(id),
  file_id uuid not null, object_key text not null,
  state text not null default 'pending' check(state in ('pending','removed')),
  removed_at timestamptz,
  primary key(request_id,file_id)
);
revoke all on model_private.purge_requests,model_private.purge_objects
  from public,anon,authenticated,foundation_worker,model_payment_adapter,model_purge;

create function public.request_document_deletion(p_document uuid,p_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o uuid := model_private.active_owner(); d public.documents; prior model_private.purge_requests;
  r jsonb; request_id uuid;
begin
  if p_key is null then raise exception 'invalid_input'; end if;
  select * into d from public.documents where id=p_document and owner_id=o for update;
  if not found then raise exception 'not_found'; end if;
  r:=model_private.receipt(o,'request_document_deletion',p_key,jsonb_build_array(p_document));
  if r is not null then return r; end if;
  if d.state='deleting' then
    select * into prior from model_private.purge_requests
      where document_id=d.id and state<>'completed';
    if not found then raise exception 'resource_deleted'; end if;
    return model_private.record_receipt(o,'request_document_deletion',p_key,
      jsonb_build_array(p_document),jsonb_build_object('purgeId',prior.id),d.id);
  end if;
  if exists(select 1 from public.jobs where document_id=d.id and status in ('queued','running'))
    then raise exception 'active_jobs'; end if;
  update public.documents set state='deleting',deletion_requested_at=clock_timestamp(),
    updated_at=clock_timestamp() where id=d.id;
  insert into model_private.purge_requests(owner_id,document_id,scope)
    values(o,d.id,'document') returning id into request_id;
  insert into model_private.purge_objects(request_id,file_id,object_key)
    select request_id,id,object_key from public.files where document_id=d.id;
  return model_private.record_receipt(o,'request_document_deletion',p_key,
    jsonb_build_array(p_document),jsonb_build_object('purgeId',request_id),d.id);
end $$;

create function public.request_account_deletion(p_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o uuid := auth.uid(); d record; request_id uuid; w public.wallets;
  r jsonb; account_state text;
begin
  if p_key is null or o is null then raise exception 'invalid_input'; end if;
  select state into account_state from public.profiles where user_id=o for update;
  if not found or account_state not in ('active','deleting') then raise exception 'account_inactive'; end if;
  r:=model_private.receipt(o,'request_account_deletion',p_key,'[]'::jsonb);
  if r is not null then return r; end if;
  if account_state='deleting' then
    select id into request_id from model_private.purge_requests
      where owner_id=o and scope='account' and state<>'completed';
    if request_id is null then raise exception 'resource_deleted'; end if;
    return model_private.record_receipt(o,'request_account_deletion',p_key,
      '[]'::jsonb,jsonb_build_object('purgeId',request_id));
  end if;
  for d in select id from public.documents where owner_id=o order by id for update loop
    null;
  end loop;
  select * into w from public.wallets where user_id=o for update;
  if exists(select 1 from public.jobs where owner_id=o and status in ('queued','running'))
    then raise exception 'active_jobs'; end if;
  if exists(select 1 from public.foundation_jobs where owner_id=o and status in ('queued','running'))
    then raise exception 'active_jobs'; end if;
  update public.profiles set state='deleting',updated_at=clock_timestamp() where user_id=o;
  update public.documents set state='deleting',deletion_requested_at=clock_timestamp(),
    updated_at=clock_timestamp() where owner_id=o;
  update public.wallets set state='closed' where id=w.id;
  insert into model_private.purge_requests(owner_id,scope)
    values(o,'account') returning id into request_id;
  insert into model_private.purge_objects(request_id,file_id,object_key)
    select request_id,id,object_key from public.files where owner_id=o;
  insert into model_private.purge_objects(request_id,file_id,object_key)
    select request_id,id,object_key from public.foundation_jobs
    where owner_id=o and object_key is not null;
  update model_private.purge_requests set state='completed',completed_at=clock_timestamp()
    where owner_id=o and scope='document' and state<>'completed';
  return model_private.record_receipt(o,'request_account_deletion',p_key,
    '[]'::jsonb,jsonb_build_object('purgeId',request_id));
end $$;

create function model_private.next_purge_object(p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r model_private.purge_requests; item model_private.purge_objects;
begin
  select * into r from model_private.purge_requests where id=p_request for update;
  if not found then raise exception 'not_found'; end if;
  if r.state='completed' then return null; end if;
  if exists(select 1 from public.files where owner_id=r.owner_id
    and (r.scope='account' or document_id=r.document_id)
    and state='pending' and upload_expires_at>clock_timestamp())
    then raise exception 'uploads_pending'; end if;
  update model_private.purge_requests set state='purging',last_error_code=null where id=r.id;
  select * into item from model_private.purge_objects
    where request_id=r.id and state='pending' order by file_id limit 1;
  if not found then return null; end if;
  return jsonb_build_object('fileId',item.file_id,'objectKey',item.object_key);
end $$;

create function model_private.mark_purge_inventory_complete(p_request uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  update model_private.purge_requests set inventory_complete=true
    where id=p_request and state<>'completed';
  if not found then raise exception 'not_found'; end if;
end $$;

create function model_private.mark_purge_object(p_request uuid,p_file uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  update model_private.purge_objects set state='removed',removed_at=clock_timestamp()
    where request_id=p_request and file_id=p_file and state='pending';
  if not found and not exists(select 1 from model_private.purge_objects
    where request_id=p_request and file_id=p_file and state='removed') then
    raise exception 'not_found';
  end if;
end $$;

create function model_private.purge_failure(p_request uuid,p_code text) returns void
language plpgsql security definer set search_path='' as $$
begin
  update model_private.purge_requests set last_error_code=p_code
    where id=p_request and state<>'completed';
end $$;

-- The document graph contains cycles. Check its foreign keys at transaction end.
do $$ declare row record; begin
  for row in select c.conname,n.nspname,t.relname
    from pg_constraint c join pg_class t on t.oid=c.conrelid
    join pg_namespace n on n.oid=t.relnamespace
    where c.contype='f' and n.nspname in ('public','model_private')
      and t.relname in ('variants','drafts','versions','jobs','analyses','job_results','files',
        'target_offers','proposal_decisions') loop
    execute format('alter table %I.%I alter constraint %I deferrable initially deferred',
      row.nspname,row.relname,row.conname);
  end loop;
end $$;

create function model_private.purge_document_rows(p_owner uuid,p_document uuid,p_keep_tombstone boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.jobs where document_id=p_document and status in ('queued','running'))
    then raise exception 'active_jobs'; end if;
  if exists(select 1 from public.files f where f.document_id=p_document and not exists(
    select 1 from model_private.purge_objects po
      join model_private.purge_requests pr on pr.id=po.request_id
      where po.file_id=f.id and po.state='removed' and pr.owner_id=p_owner
        and (pr.document_id=p_document or pr.scope='account')))
    then raise exception 'objects_pending'; end if;
  if p_keep_tombstone then
    insert into model_private.deleted_document_creations(owner_id,request_key)
      select owner_id,request_key from model_private.mutation_receipts
      where document_id=p_document and operation='create_document'
      on conflict do nothing;
  end if;
  delete from model_private.mutation_receipts where document_id=p_document;
  update public.credit_movements set job_id=null where job_id in
    (select id from public.jobs where document_id=p_document);
  update public.credit_reservations set job_id=null where job_id in
    (select id from public.jobs where document_id=p_document);
  delete from pgmq.q_cv_jobs where message->>'jobId' in
    (select id::text from public.jobs where document_id=p_document);
  delete from pgmq.a_cv_jobs where message->>'jobId' in
    (select id::text from public.jobs where document_id=p_document);
  delete from public.job_results where job_id in
    (select id from public.jobs where document_id=p_document);
  delete from public.analyses where document_id=p_document;
  delete from public.proposal_decisions where document_id=p_document;
  delete from public.drafts where document_id=p_document;
  delete from public.files where document_id=p_document;
  delete from public.jobs where document_id=p_document;
  delete from public.versions where document_id=p_document;
  delete from public.target_offers where document_id=p_document;
  delete from public.variants where document_id=p_document;
  delete from public.documents where id=p_document and owner_id=p_owner;
end $$;

create function model_private.run_purge(p_request uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r model_private.purge_requests; d record;
begin
  select * into r from model_private.purge_requests where id=p_request for update;
  if not found then raise exception 'not_found'; end if;
  if r.state='completed' then return jsonb_build_object('state','completed'); end if;
  if not r.inventory_complete or exists(select 1 from model_private.purge_objects
    where request_id=r.id and state='pending')
    then raise exception 'objects_pending'; end if;
  if r.scope='document' then
    perform 1 from public.profiles where user_id=r.owner_id for update;
    perform 1 from public.documents where id=r.document_id for update;
    perform model_private.purge_document_rows(r.owner_id,r.document_id,true);
  else
    perform 1 from public.profiles where user_id=r.owner_id for update;
    for d in select id from public.documents where owner_id=r.owner_id order by id for update loop
      perform model_private.purge_document_rows(r.owner_id,d.id,false);
    end loop;
    delete from model_private.mutation_receipts where owner_id=r.owner_id;
    delete from model_private.deleted_document_creations where owner_id=r.owner_id;
    delete from pgmq.q_foundation_demo where message->>'jobId' in
      (select id::text from public.foundation_jobs where owner_id=r.owner_id);
    delete from pgmq.a_foundation_demo where message->>'jobId' in
      (select id::text from public.foundation_jobs where owner_id=r.owner_id);
    delete from public.foundation_jobs where owner_id=r.owner_id;
    delete from public.foundation_allowed_users where user_id=r.owner_id;
    delete from model_private.admin_roles where user_id=r.owner_id;
    delete from model_private.catalog_receipts where actor_id=r.owner_id;
    update public.wallets set user_id=null,state='closed' where user_id=r.owner_id;
    delete from public.profiles where user_id=r.owner_id;
    delete from auth.users where id=r.owner_id;
  end if;
  if r.scope='account' then
    delete from model_private.purge_objects where request_id in
      (select id from model_private.purge_requests where owner_id=r.owner_id);
  else
    delete from model_private.purge_objects where request_id=r.id;
  end if;
  update model_private.purge_requests set state='completed',completed_at=clock_timestamp(),
    last_error_code=null where id=r.id;
  return jsonb_build_object('state','completed');
end $$;

create function model_private.pending_purges(p_limit integer default 20) returns table(id uuid)
language sql security definer set search_path='' as $$
  select id from model_private.purge_requests where state<>'completed'
    order by requested_at,id limit least(greatest(p_limit,1),100);
$$;

create function model_private.purge_target(p_request uuid) returns jsonb
language sql security definer set search_path='' as $$
  select jsonb_build_object('scope',scope,'ownerId',owner_id,'documentId',document_id)
    from model_private.purge_requests where id=p_request and state<>'completed';
$$;

revoke execute on function public.request_document_deletion(uuid,uuid),
  public.request_account_deletion(uuid) from public,anon,authenticated,foundation_worker,model_payment_adapter,model_purge;
grant execute on function public.request_document_deletion(uuid,uuid),
  public.request_account_deletion(uuid) to authenticated;
revoke execute on function model_private.next_purge_object(uuid),
  model_private.mark_purge_object(uuid,uuid),model_private.purge_failure(uuid,text),
  model_private.mark_purge_inventory_complete(uuid),
  model_private.run_purge(uuid),model_private.pending_purges(integer),
  model_private.purge_target(uuid),
  model_private.purge_document_rows(uuid,uuid,boolean)
  from public,anon,authenticated,foundation_worker,model_payment_adapter,model_purge;
grant execute on function model_private.next_purge_object(uuid),
  model_private.mark_purge_object(uuid,uuid),model_private.purge_failure(uuid,text),
  model_private.mark_purge_inventory_complete(uuid),
  model_private.run_purge(uuid),model_private.pending_purges(integer),
  model_private.purge_target(uuid) to model_purge;
