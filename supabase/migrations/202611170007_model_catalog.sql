-- Catalogue mutations are confined to the catalog application role and audited.
create table model_private.catalog_receipts (
  request_key uuid primary key, actor_id uuid not null references auth.users(id),
  fingerprint text not null, result jsonb not null, created_at timestamptz not null default now()
);
revoke all on model_private.catalog_receipts from public,anon,authenticated,foundation_worker,model_payment_adapter;

create function public.publish_pack_revision(p_code text,p_name_fr text,p_name_en text,
  p_credits bigint,p_amount bigint,p_currency text,p_exponent integer,p_reason text,p_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); pack public.packs; receipt model_private.catalog_receipts;
  fp text:=model_private.fingerprint(jsonb_build_array(p_code,p_name_fr,p_name_en,p_credits,p_amount,p_currency,p_exponent,p_reason));
  revision_id uuid; result jsonb; next_number bigint;
begin
  if actor is null or not exists(select 1 from model_private.admin_roles where user_id=actor and role='catalog')
    then raise exception 'forbidden'; end if;
  if p_key is null or nullif(btrim(p_code),'') is null or nullif(btrim(p_name_fr),'') is null
    or nullif(btrim(p_name_en),'') is null or nullif(btrim(p_reason),'') is null
    or p_credits is null or p_credits<=0 or p_amount is null or p_amount<=0
    or p_currency !~ '^[A-Z]{3}$' or p_exponent not between 0 and 3 then raise exception 'invalid_input'; end if;
  perform pg_advisory_xact_lock(hashtextextended('model-pack:'||p_code,0));
  select * into receipt from model_private.catalog_receipts where request_key=p_key;
  if found then
    if receipt.actor_id<>actor or receipt.fingerprint<>fp then raise exception 'idempotency_conflict'; end if;
    return receipt.result;
  end if;
  select * into pack from public.packs where code=p_code for update;
  if not found then
    insert into public.packs(code,name_fr,name_en) values(p_code,p_name_fr,p_name_en) returning * into pack;
  else
    update public.packs set name_fr=p_name_fr,name_en=p_name_en where id=pack.id;
  end if;
  select coalesce(max(number),0)+1 into next_number from public.pack_revisions where pack_id=pack.id;
  insert into public.pack_revisions(pack_id,number,credits,amount_minor,currency,currency_exponent)
    values(pack.id,next_number,p_credits,p_amount,p_currency,p_exponent) returning id into revision_id;
  update public.packs set current_revision_id=revision_id,enabled=true where id=pack.id;
  insert into model_private.admin_audit(actor_kind,actor_user_id,actor_ref,action,target_type,target_id,reason,request_key)
    values('user',actor,actor,'publish_pack_revision','pack',pack.id,p_reason,p_key);
  result:=jsonb_build_object('packId',pack.id,'revisionId',revision_id,'number',next_number::text);
  insert into model_private.catalog_receipts(request_key,actor_id,fingerprint,result) values(p_key,actor,fp,result);
  return result;
end $$;

create function public.set_pack_enabled(p_pack uuid,p_enabled boolean,p_reason text,p_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); pack public.packs; receipt model_private.catalog_receipts;
  fp text:=model_private.fingerprint(jsonb_build_array(p_pack,p_enabled,p_reason)); result jsonb;
begin
  if actor is null or not exists(select 1 from model_private.admin_roles where user_id=actor and role='catalog')
    then raise exception 'forbidden'; end if;
  if p_key is null or p_enabled is null or nullif(btrim(p_reason),'') is null then raise exception 'invalid_input'; end if;
  select * into receipt from model_private.catalog_receipts where request_key=p_key;
  if found then
    if receipt.actor_id<>actor or receipt.fingerprint<>fp then raise exception 'idempotency_conflict'; end if;
    return receipt.result;
  end if;
  select * into pack from public.packs where id=p_pack for update;
  if not found then raise exception 'not_found'; end if;
  if p_enabled and pack.current_revision_id is null then raise exception 'pack_changed'; end if;
  update public.packs set enabled=p_enabled where id=pack.id;
  insert into model_private.admin_audit(actor_kind,actor_user_id,actor_ref,action,target_type,target_id,reason,request_key)
    values('user',actor,actor,'set_pack_enabled','pack',pack.id,p_reason,p_key);
  result:=jsonb_build_object('packId',pack.id,'enabled',p_enabled);
  insert into model_private.catalog_receipts(request_key,actor_id,fingerprint,result) values(p_key,actor,fp,result);
  return result;
end $$;

revoke execute on function public.publish_pack_revision(text,text,text,bigint,bigint,text,integer,text,uuid),
  public.set_pack_enabled(uuid,boolean,text,uuid) from public,anon,foundation_worker,model_payment_adapter;
grant execute on function public.publish_pack_revision(text,text,text,bigint,bigint,text,integer,text,uuid),
  public.set_pack_enabled(uuid,boolean,text,uuid) to authenticated;
