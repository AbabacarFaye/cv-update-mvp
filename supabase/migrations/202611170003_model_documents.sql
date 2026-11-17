-- Document variants, provenance, decisions and durable original files.
create table public.target_offers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null, document_id uuid not null, variant_id uuid not null unique,
  text text not null check (length(btrim(text)) > 0), job_title text, company text, url text,
  created_at timestamptz not null default now(),
  foreign key (owner_id,document_id,variant_id) references public.variants(owner_id,document_id,id),
  check (url is null or url ~* '^https?://[^[:space:]/]+')
);
create table public.proposal_decisions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null, document_id uuid not null, variant_id uuid not null,
  proposed_version_id uuid not null unique,
  decision text not null check (decision in ('accepted','rejected')),
  decided_at timestamptz not null default now(), created_at timestamptz not null default now(),
  foreign key (owner_id,document_id,variant_id,proposed_version_id)
    references public.versions(owner_id,document_id,variant_id,id)
);
create table public.files (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, document_id uuid not null,
  job_id uuid, role text not null check (role in ('original','export','temporary')),
  object_key text not null unique, media_type text not null, size_bytes bigint not null check (size_bytes >= 0),
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  state text not null check (state in ('pending','available','purging')),
  upload_expires_at timestamptz, created_at timestamptz not null default now(),
  unique(owner_id,document_id,id),
  foreign key (owner_id,document_id) references public.documents(owner_id,id),
  foreign key (owner_id,document_id,job_id) references public.jobs(owner_id,document_id,id),
  check ((state='pending') = (upload_expires_at is not null)),
  check (role='original' or job_id is not null)
);
create index offers_owner_created on public.target_offers(owner_id,created_at,id);
create index decisions_owner_created on public.proposal_decisions(owner_id,created_at,id);
create index files_owner_created on public.files(owner_id,created_at,id);

-- A draft can start from a version in another variant of the same document.

create function model_private.check_variant_offer() returns trigger language plpgsql set search_path='' as $$
begin
  if not exists(select 1 from public.variants where id=new.variant_id and kind='adaptation') then
    raise exception 'invalid_offer';
  end if;
  return new;
end $$;
create trigger offer_only_for_adaptation before insert or update on public.target_offers
  for each row execute function model_private.check_variant_offer();
create function model_private.protect_launched_offer() returns trigger language plpgsql set search_path='' as $$
begin
  if old.text is distinct from new.text and exists(select 1 from public.jobs where variant_id=old.variant_id) then
    raise exception 'offer_immutable';
  end if;
  return new;
end $$;
create trigger launched_offer_immutable before update on public.target_offers
  for each row execute function model_private.protect_launched_offer();
create trigger immutable_proposal_decision before update on public.proposal_decisions
  for each row execute function model_private.immutable_row();

-- Reuse the receipt contract of the first slice. These operations take the caller from auth.uid().
create function public.create_variant(
  p_document uuid,p_name text,p_kind text,p_language text,p_source uuid,p_offer jsonb,p_key uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare o uuid := model_private.active_owner(); v uuid; s public.versions; d public.drafts; r jsonb;
  args jsonb := jsonb_build_array(p_document,p_name,p_kind,p_language,p_source,p_offer);
  initial_content jsonb := '{"schemaVersion":1,"contact":{"fullName":null,"email":null,"phone":null,"location":null,"links":[]},"headline":"","summary":"","sections":[]}'::jsonb;
begin
  perform model_private.lock_document(o,p_document);
  r := model_private.receipt(o,'create_variant',p_key,args); if r is not null then return r; end if;
  if p_name is null or btrim(p_name)='' or p_kind not in ('general','translation','adaptation')
    or p_language not in ('fr','en') then raise exception 'invalid_input'; end if;
  if p_kind='adaptation' then
    if p_offer is null or jsonb_typeof(p_offer)<>'object' or not p_offer ? 'text'
      or p_offer-array['text','jobTitle','company','url']<>'{}'::jsonb
      or jsonb_typeof(p_offer->'text')<>'string' or btrim(p_offer->>'text')=''
      or exists(select 1 from jsonb_each(p_offer) x where x.key in ('jobTitle','company','url')
        and jsonb_typeof(x.value) not in ('string','null'))
      or (p_offer->>'url' is not null and p_offer->>'url' !~* '^https?://[^[:space:]/]+')
    then raise exception 'invalid_offer'; end if;
  elsif p_offer is not null then raise exception 'invalid_offer'; end if;
  if p_source is not null then
    select * into s from public.versions where id=p_source and owner_id=o and document_id=p_document;
    if not found then raise exception 'not_found'; end if;
    initial_content := s.content;
  end if;
  insert into public.variants(owner_id,document_id,name,language,kind)
    values(o,p_document,p_name,p_language,p_kind) returning id into v;
  if p_kind='adaptation' then
    insert into public.target_offers(owner_id,document_id,variant_id,text,job_title,company,url)
      values(o,p_document,v,p_offer->>'text',p_offer->>'jobTitle',p_offer->>'company',p_offer->>'url');
  end if;
  insert into public.drafts(owner_id,document_id,variant_id,base_version_id,content,template_revision_id,settings)
    values(o,p_document,v,p_source,initial_content,s.template_revision_id,coalesce(s.settings,'{}'::jsonb)) returning * into d;
  return model_private.record_receipt(o,'create_variant',p_key,args,
    jsonb_build_object('variantId',v,'revision','0'),p_document);
end $$;

create function public.restore_version(
  p_source uuid,p_variant uuid,p_revision bigint,p_current uuid,p_key uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare o uuid := model_private.active_owner(); v public.variants; s public.versions; d public.drafts;
  r jsonb; vid uuid; n bigint; args jsonb := jsonb_build_array(p_source,p_variant,p_revision,p_current);
begin
  select * into v from public.variants where id=p_variant and owner_id=o;
  if not found then raise exception 'not_found'; end if;
  perform model_private.lock_document(o,v.document_id);
  select * into v from public.variants where id=v.id for update;
  r := model_private.receipt(o,'restore_version',p_key,args); if r is not null then return r; end if;
  select * into s from public.versions where id=p_source and owner_id=o and document_id=v.document_id;
  if not found then raise exception 'not_found'; end if;
  select * into d from public.drafts where variant_id=v.id;
  if p_revision is distinct from d.revision then raise exception 'draft_conflict'; end if;
  if p_current is distinct from v.current_version_id then raise exception 'version_conflict'; end if;
  select coalesce(max(number),0)+1 into n from public.versions where variant_id=v.id;
  insert into public.versions(owner_id,document_id,variant_id,number,source_version_id,origin,content,template_revision_id,settings)
    values(o,v.document_id,v.id,n,s.id,'restore',s.content,s.template_revision_id,s.settings) returning id into vid;
  update public.variants set current_version_id=vid,updated_at=now() where id=v.id;
  update public.drafts set base_version_id=vid,content=s.content,template_revision_id=s.template_revision_id,
    settings=s.settings,revision=revision+1,updated_at=now() where id=d.id;
  return model_private.record_receipt(o,'restore_version',p_key,args,
    jsonb_build_object('versionId',vid,'revision',(d.revision+1)::text,'number',n::text),v.document_id);
end $$;

create function public.decide_proposal(
  p_proposed uuid,p_decision text,p_revision bigint,p_current uuid,p_key uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare o uuid := model_private.active_owner(); s public.versions; v public.variants; d public.drafts;
  r jsonb; existing public.proposal_decisions;
  args jsonb := jsonb_build_array(p_proposed,p_decision,p_revision,p_current);
begin
  select * into s from public.versions where id=p_proposed and owner_id=o and origin='ai';
  if not found then raise exception 'not_found'; end if;
  perform model_private.lock_document(o,s.document_id);
  select * into v from public.variants where id=s.variant_id for update;
  r := model_private.receipt(o,'decide_proposal',p_key,args); if r is not null then return r; end if;
  if p_decision not in ('accepted','rejected') then raise exception 'invalid_input'; end if;
  select * into existing from public.proposal_decisions where proposed_version_id=s.id;
  if found then raise exception 'already_decided'; end if;
  select * into d from public.drafts where variant_id=v.id;
  if p_decision='accepted' then
    if p_revision is distinct from d.revision then raise exception 'draft_conflict'; end if;
    if p_current is distinct from v.current_version_id or s.source_version_id is distinct from v.current_version_id then
      raise exception 'version_conflict'; end if;
    update public.variants set current_version_id=s.id,updated_at=now() where id=v.id;
    update public.drafts set base_version_id=s.id,content=s.content,template_revision_id=s.template_revision_id,
      settings=s.settings,revision=revision+1,updated_at=now() where id=d.id;
  end if;
  insert into public.proposal_decisions(owner_id,document_id,variant_id,proposed_version_id,decision)
    values(o,s.document_id,v.id,s.id,p_decision);
  return model_private.record_receipt(o,'decide_proposal',p_key,args,
    jsonb_build_object('decision',p_decision,'currentVersionId',
      case when p_decision='accepted' then s.id else v.current_version_id end,
      'revision',case when p_decision='accepted' then (d.revision+1)::text else d.revision::text end),s.document_id);
end $$;

-- An object key is generated from trusted IDs and never accepted from the browser.
create function public.register_file(
  p_document uuid,p_media_type text,p_size_bytes bigint,p_sha256 text,p_key uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare o uuid := model_private.active_owner(); f uuid; r jsonb;
  args jsonb := jsonb_build_array(p_document,p_media_type,p_size_bytes,p_sha256);
begin
  perform model_private.lock_document(o,p_document);
  r := model_private.receipt(o,'register_file',p_key,args); if r is not null then return r; end if;
  if p_media_type is null or btrim(p_media_type)='' or p_size_bytes is null or p_size_bytes<0
    or (p_sha256 is not null and p_sha256 !~ '^[0-9a-f]{64}$') then raise exception 'invalid_file'; end if;
  f := gen_random_uuid();
  insert into public.files(id,owner_id,document_id,role,object_key,media_type,size_bytes,sha256,state,upload_expires_at)
    values(f,o,p_document,'original','model/'||o||'/'||p_document||'/'||f,p_media_type,p_size_bytes,p_sha256,
      'pending',clock_timestamp()+interval '15 minutes');
  return model_private.record_receipt(o,'register_file',p_key,args,
    jsonb_build_object('fileId',f,'objectKey','model/'||o||'/'||p_document||'/'||f),p_document);
end $$;
create function model_private.complete_file(
  p_file uuid,p_media_type text,p_size_bytes bigint,p_sha256 text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare f public.files;
begin
  select * into f from public.files where id=p_file for update;
  if not found or f.role<>'original' then raise exception 'invalid_file'; end if;
  if f.state='available' then
    if f.media_type is distinct from p_media_type or f.size_bytes is distinct from p_size_bytes
      or f.sha256 is distinct from p_sha256 then raise exception 'invalid_file'; end if;
    return jsonb_build_object('fileId',f.id,'state','available');
  end if;
  if f.state<>'pending' or f.upload_expires_at<=clock_timestamp() then raise exception 'expired_upload'; end if;
  if f.media_type is distinct from p_media_type or f.size_bytes is distinct from p_size_bytes
    or f.sha256 is distinct from p_sha256 then raise exception 'invalid_file'; end if;
  update public.files set state='available',upload_expires_at=null where id=f.id;
  return jsonb_build_object('fileId',f.id,'state','available');
end $$;

do $$ declare t text; begin
  foreach t in array array['target_offers','proposal_decisions','files'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated,foundation_worker',t);
    execute format('create policy own_content on public.%I for select to authenticated using(owner_id=(select auth.uid()) and model_private.owns_document((select auth.uid()),document_id))',t);
    execute format('grant select on public.%I to authenticated',t);
  end loop;
end $$;
revoke execute on function model_private.check_variant_offer(),model_private.protect_launched_offer(),
  model_private.complete_file(uuid,text,bigint,text) from public,anon,authenticated,foundation_worker;
grant execute on function model_private.complete_file(uuid,text,bigint,text) to foundation_worker;
revoke execute on function public.create_variant(uuid,text,text,text,uuid,jsonb,uuid),
  public.restore_version(uuid,uuid,bigint,uuid,uuid),
  public.decide_proposal(uuid,text,bigint,uuid,uuid),
  public.register_file(uuid,text,bigint,text,uuid) from public,anon,authenticated,foundation_worker;
grant execute on function public.create_variant(uuid,text,text,text,uuid,jsonb,uuid),
  public.restore_version(uuid,uuid,bigint,uuid,uuid),
  public.decide_proposal(uuid,text,bigint,uuid,uuid),
  public.register_file(uuid,text,bigint,text,uuid) to authenticated;
