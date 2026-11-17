-- A synthetic import contract exercises the persistence and adoption rules.
alter table public.jobs add column input_file_id uuid;
alter table public.jobs add column import_template_revision_id uuid references public.template_revisions(id);
alter table public.jobs add column import_settings jsonb;
alter table public.jobs add column import_draft_revision bigint;
alter table public.jobs add column import_current_version_id uuid;
alter table public.jobs add foreign key (owner_id,document_id,input_file_id)
  references public.files(owner_id,document_id,id);
alter table public.jobs add foreign key (owner_id,document_id,import_current_version_id)
  references public.versions(owner_id,document_id,id);
alter table public.jobs add check (
  (input_file_id is null and import_template_revision_id is null and import_settings is null and import_draft_revision is null and import_current_version_id is null)
  or (input_file_id is not null and input_version_id is null and variant_id is not null
    and import_template_revision_id is not null and import_settings is not null and import_draft_revision is not null)
);
alter table public.job_results alter column analysis_id drop not null;
alter table public.job_results add column imported_version_id uuid unique references public.versions(id);
alter table public.job_results add column import_adopted_at timestamptz;
alter table public.job_results add check (num_nonnulls(analysis_id,imported_version_id)=1);
alter table public.job_results add check (import_adopted_at is null or imported_version_id is not null);

create function model_private.validate_job_result() returns trigger language plpgsql set search_path='' as $$
declare service_code text; v public.versions; j public.jobs;
begin
  select jobs.* into j from public.jobs jobs where jobs.id=new.job_id;
  select s.code into service_code from public.service_revisions sr join public.services s on s.id=sr.service_id where sr.id=j.service_revision_id;
  if service_code='ats' and new.analysis_id is not null and new.imported_version_id is null then return new; end if;
  if service_code='import' and new.imported_version_id is not null and new.analysis_id is null then
    select * into v from public.versions where id=new.imported_version_id;
    if v.owner_id=j.owner_id and v.document_id=j.document_id and v.variant_id=j.variant_id and v.origin='import' then return new; end if;
  end if;
  raise exception 'invalid_result';
end $$;
create trigger typed_job_result before insert on public.job_results
  for each row execute function model_private.validate_job_result();

create function public.start_job(
  p_service text,p_service_revision uuid,p_cost bigint,p_file uuid,p_variant uuid,
  p_template uuid,p_settings jsonb,p_draft_revision bigint,p_current uuid,p_key uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare o uuid := model_private.active_owner(); v public.variants; d public.drafts; f public.files;
  w public.wallets; s public.services; sr public.service_revisions; j public.jobs;
  args jsonb := jsonb_build_array(p_service,p_service_revision,p_cost,p_file,p_variant,p_template,p_settings,p_draft_revision,p_current);
  fp text;
begin
  if p_key is null then raise exception 'invalid_input'; end if;
  select * into v from public.variants where id=p_variant and owner_id=o;
  if not found then raise exception 'not_found'; end if;
  perform model_private.lock_document(o,v.document_id);
  select * into v from public.variants where id=v.id for update;
  select * into w from public.wallets where user_id=o for update;
  if not found then raise exception 'account_inactive'; end if;
  fp := model_private.fingerprint(args);
  select * into j from public.jobs where owner_id=o and request_key=p_key;
  if found then
    if j.request_fingerprint<>fp then raise exception 'idempotency_conflict'; end if;
    return jsonb_build_object('jobId',j.id);
  end if;
  if p_service is distinct from 'import' then raise exception 'service_disabled'; end if;
  select * into s from public.services where code='import';
  if not found or not s.enabled then raise exception 'service_disabled'; end if;
  if p_service_revision is distinct from s.current_revision_id then raise exception 'price_changed'; end if;
  select * into sr from public.service_revisions where id=s.current_revision_id;
  if p_cost is distinct from sr.cost_credits then raise exception 'price_changed'; end if;
  if sr.cost_credits<>0 or sr.input_contract<>'validation_file_v1' or sr.result_contract<>'validation_import_v1' then
    raise exception 'service_disabled';
  end if;
  select * into f from public.files where id=p_file and owner_id=o and document_id=v.document_id and role='original' and state='available';
  if not found then raise exception 'invalid_file'; end if;
  select * into d from public.drafts where variant_id=v.id;
  if p_draft_revision is distinct from d.revision then raise exception 'draft_conflict'; end if;
  if p_current is distinct from v.current_version_id then raise exception 'version_conflict'; end if;
  perform model_private.validate_presentation(p_template,p_settings);
  insert into public.jobs(owner_id,document_id,variant_id,input_file_id,service_revision_id,request_key,request_fingerprint,
    import_template_revision_id,import_settings,import_draft_revision,import_current_version_id,deadline_at)
    values(o,v.document_id,v.id,f.id,sr.id,p_key,fp,p_template,p_settings,p_draft_revision,p_current,
      clock_timestamp()+make_interval(secs=>sr.deadline_seconds)) returning * into j;
  perform pgmq.send('cv_jobs',jsonb_build_object('version',1,'jobId',j.id));
  return jsonb_build_object('jobId',j.id);
end $$;

create or replace function model_private.claim_job(p_job uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.jobs := model_private.lock_job(p_job); sr public.service_revisions; token uuid; until_at timestamptz;
begin
  if j.status in ('succeeded','failed') then perform model_private.archive_job_messages(j.id); return jsonb_build_object('status','job_terminal'); end if;
  select * into sr from public.service_revisions where id=j.service_revision_id;
  if j.deadline_at<=clock_timestamp() then perform model_private.release_job(j.id,'deadline_exceeded'); return jsonb_build_object('status','job_terminal'); end if;
  if j.lease_until>clock_timestamp() then return jsonb_build_object('status','lease_conflict'); end if;
  if j.attempt_count>=sr.max_attempts then perform model_private.release_job(j.id,'attempts_exhausted'); return jsonb_build_object('status','job_terminal'); end if;
  token := gen_random_uuid(); until_at := least(j.deadline_at,clock_timestamp()+make_interval(secs=>sr.lease_seconds));
  update public.jobs set status='running',attempt_count=attempt_count+1,lease_token=token,lease_until=until_at where id=j.id;
  return jsonb_build_object('status','claimed','jobId',j.id,'leaseToken',token,'leaseUntil',until_at,'attemptTimeoutSeconds',sr.attempt_timeout_seconds,
    'inputContract',sr.input_contract,'resultContract',sr.result_contract,
    'content',(select content from public.versions where id=j.input_version_id),
    'file',case when j.input_file_id is not null then
      (select jsonb_build_object('id',id,'objectKey',object_key,'mediaType',media_type,'sizeBytes',size_bytes::text,'sha256',sha256)
        from public.files where id=j.input_file_id) else null end);
end $$;

create or replace function model_private.complete_job(p_job uuid,p_token uuid,p_result jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.jobs := model_private.lock_job(p_job); sr public.service_revisions; aid uuid; vid uuid;
  r public.credit_reservations; n bigint; d public.drafts; v public.variants; adopted boolean := false;
begin
  if j.status in ('succeeded','failed') then return jsonb_build_object('status',j.status); end if;
  if j.status<>'running' or j.lease_token is distinct from p_token or j.lease_until<=clock_timestamp() then raise exception 'stale_lease'; end if;
  if j.deadline_at<=clock_timestamp() then raise exception 'deadline_exceeded'; end if;
  select * into sr from public.service_revisions where id=j.service_revision_id;
  if sr.result_contract='validation_ats_v1' then
    if p_result is distinct from '{"methodVersion":"validation_v1","score":0,"criteria":[],"findings":[],"limitations":["Synthetic persistence validation only"]}'::jsonb then raise exception 'invalid_result'; end if;
    select * into r from public.credit_reservations where job_id=j.id and state='held' for update;
    if not found then raise exception 'invalid_reservation'; end if;
    insert into public.analyses(owner_id,document_id,input_version_id,job_id,method_version,score,criteria,findings,limitations)
      values(j.owner_id,j.document_id,j.input_version_id,j.id,'validation_v1',0,'[]','[]',array['Synthetic persistence validation only']) returning id into aid;
    insert into public.job_results(job_id,analysis_id) values(j.id,aid);
    insert into public.credit_movements(wallet_id,lot_id,delta,kind,operation_key,job_id,reason_code)
      select r.wallet_id,a.lot_id,-a.quantity,'consume','capture:'||r.operation_key||':'||a.lot_id,j.id,'result_available'
      from public.credit_allocations a where a.reservation_id=r.id;
    update public.credit_reservations set state='captured',resolved_at=clock_timestamp() where id=r.id;
  elsif sr.result_contract='validation_import_v1' then
    if jsonb_typeof(p_result)<>'object' or not p_result ? 'content' or p_result-array['content']<>'{}'::jsonb
      or not model_private.valid_content(p_result->'content') then raise exception 'invalid_result'; end if;
    select * into v from public.variants where id=j.variant_id;
    select * into d from public.drafts where variant_id=j.variant_id;
    select coalesce(max(number),0)+1 into n from public.versions where variant_id=j.variant_id;
    insert into public.versions(owner_id,document_id,variant_id,number,source_version_id,origin,content,template_revision_id,settings)
      values(j.owner_id,j.document_id,j.variant_id,n,j.import_current_version_id,'import',p_result->'content',j.import_template_revision_id,j.import_settings)
      returning id into vid;
    adopted := d.revision=j.import_draft_revision and v.current_version_id is not distinct from j.import_current_version_id;
    insert into public.job_results(job_id,imported_version_id,import_adopted_at)
      values(j.id,vid,case when adopted then clock_timestamp() else null end);
    if adopted then
      update public.variants set current_version_id=vid,updated_at=now() where id=v.id;
      update public.drafts set base_version_id=vid,content=p_result->'content',template_revision_id=j.import_template_revision_id,
        settings=j.import_settings,revision=revision+1,updated_at=now() where id=d.id;
    end if;
  else raise exception 'invalid_result'; end if;
  update public.jobs set status='succeeded',completed_at=clock_timestamp(),lease_token=null,lease_until=null where id=j.id;
  perform model_private.archive_job_messages(j.id);
  return jsonb_build_object('status','succeeded','importedVersionId',vid,'adopted',adopted);
end $$;

create function public.adopt_import(p_job uuid,p_revision bigint,p_current uuid,p_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o uuid := model_private.active_owner(); j public.jobs; v public.variants; d public.drafts;
  result_row public.job_results; imported public.versions; r jsonb;
  args jsonb := jsonb_build_array(p_job,p_revision,p_current);
begin
  select * into j from public.jobs where id=p_job and owner_id=o;
  if not found then raise exception 'not_found'; end if;
  perform model_private.lock_document(o,j.document_id);
  select * into v from public.variants where id=j.variant_id for update;
  r := model_private.receipt(o,'adopt_import',p_key,args); if r is not null then return r; end if;
  select * into result_row from public.job_results where job_id=j.id and imported_version_id is not null for update;
  if not found or j.status<>'succeeded' then raise exception 'not_found'; end if;
  if result_row.import_adopted_at is not null then raise exception 'already_adopted'; end if;
  select * into d from public.drafts where variant_id=v.id;
  if p_revision is distinct from d.revision then raise exception 'draft_conflict'; end if;
  if p_current is distinct from v.current_version_id then raise exception 'version_conflict'; end if;
  select * into imported from public.versions where id=result_row.imported_version_id;
  update public.variants set current_version_id=imported.id,updated_at=now() where id=v.id;
  update public.drafts set base_version_id=imported.id,content=imported.content,template_revision_id=imported.template_revision_id,
    settings=imported.settings,revision=revision+1,updated_at=now() where id=d.id;
  update public.job_results set import_adopted_at=clock_timestamp() where job_id=j.id;
  return model_private.record_receipt(o,'adopt_import',p_key,args,
    jsonb_build_object('versionId',imported.id,'revision',(d.revision+1)::text),j.document_id);
end $$;

revoke execute on function model_private.validate_job_result() from public,anon,authenticated,foundation_worker;
revoke execute on function public.start_job(text,uuid,bigint,uuid,uuid,uuid,jsonb,bigint,uuid,uuid),
  public.adopt_import(uuid,bigint,uuid,uuid) from public,anon,authenticated,foundation_worker;
grant execute on function public.start_job(text,uuid,bigint,uuid,uuid,uuid,jsonb,bigint,uuid,uuid),
  public.adopt_import(uuid,bigint,uuid,uuid) to authenticated;
