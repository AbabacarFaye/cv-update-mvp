-- First persistence slice. Commercial service/catalog activation is deliberately absent.
create schema model_private;
revoke all on schema model_private from public, anon, authenticated;
grant usage on schema model_private to foundation_worker;

create table public.profiles (
  user_id uuid primary key references auth.users(id),
  locale text not null default 'fr' check (locale in ('fr','en')),
  state text not null default 'active' check (state in ('active','suspended','deleting')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.documents (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references public.profiles(user_id),
  name text not null check (length(btrim(name)) > 0), state text not null default 'active' check (state in ('active','deleting')),
  deletion_requested_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(owner_id,id)
);
create table public.variants (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, document_id uuid not null,
  name text not null, language text not null check (language in ('fr','en')),
  kind text not null check (kind in ('general','translation','adaptation')), current_version_id uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key(owner_id,document_id) references public.documents(owner_id,id), unique(owner_id,document_id,id)
);
create table public.templates (
  id uuid primary key default gen_random_uuid(), code text not null unique, name_fr text not null, name_en text not null,
  enabled boolean not null default false, created_at timestamptz not null default now()
);
create table public.template_revisions (
  id uuid primary key default gen_random_uuid(), template_id uuid not null references public.templates(id),
  number bigint not null check (number > 0), renderer_key text not null, renderer_version text not null,
  settings_schema jsonb not null, default_settings jsonb not null,
  state text not null check (state in ('draft','published')), created_at timestamptz not null default now(), unique(template_id,number)
);
create table public.versions (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, document_id uuid not null, variant_id uuid not null,
  number bigint not null check (number > 0), source_version_id uuid,
  origin text not null check (origin in ('import','manual','ai','restore','translation')),
  content jsonb not null, template_revision_id uuid not null references public.template_revisions(id), settings jsonb not null,
  created_at timestamptz not null default now(), unique(variant_id,number), unique(owner_id,document_id,id), unique(owner_id,document_id,variant_id,id),
  foreign key(owner_id,document_id,variant_id) references public.variants(owner_id,document_id,id),
  foreign key(owner_id,document_id,source_version_id) references public.versions(owner_id,document_id,id)
);
alter table public.variants add foreign key(owner_id,document_id,id,current_version_id) references public.versions(owner_id,document_id,variant_id,id);
create table public.drafts (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, document_id uuid not null, variant_id uuid not null unique,
  base_version_id uuid, revision bigint not null default 0 check (revision >= 0), content jsonb not null,
  template_revision_id uuid references public.template_revisions(id), settings jsonb not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  foreign key(owner_id,document_id,variant_id) references public.variants(owner_id,document_id,id),
  foreign key(owner_id,document_id,base_version_id) references public.versions(owner_id,document_id,id)
);
create table public.wallets (
  id uuid primary key default gen_random_uuid(), user_id uuid unique references auth.users(id) on delete set null,
  state text not null default 'active' check (state in ('active','blocked','closed')), created_at timestamptz not null default now()
);
create table public.services (
  id uuid primary key default gen_random_uuid(), code text not null unique check (code in ('import','ats','optimize','adapt','export_pdf','export_docx')),
  enabled boolean not null default false, current_revision_id uuid, created_at timestamptz not null default now()
);
create table public.service_revisions (
  id uuid primary key default gen_random_uuid(), service_id uuid not null references public.services(id), number bigint not null check (number > 0),
  cost_credits bigint not null check (cost_credits >= 0), max_attempts integer not null check (max_attempts > 0),
  deadline_seconds integer not null check (deadline_seconds > 0), attempt_timeout_seconds integer not null check (attempt_timeout_seconds > 0),
  lease_seconds integer not null check (lease_seconds > 0), input_contract text not null, result_contract text not null,
  created_at timestamptz not null default now(), unique(service_id,number), unique(service_id,id)
);
alter table public.services add foreign key(id,current_revision_id) references public.service_revisions(service_id,id);
create table public.jobs (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, document_id uuid not null, variant_id uuid,
  input_version_id uuid, service_revision_id uuid not null references public.service_revisions(id), request_key uuid not null,
  request_fingerprint text not null, status text not null default 'queued' check (status in ('queued','running','succeeded','failed')),
  attempt_count integer not null default 0 check (attempt_count >= 0), lease_token uuid, lease_until timestamptz,
  deadline_at timestamptz not null, completed_at timestamptz, error_code text, created_at timestamptz not null default now(),
  unique(owner_id,request_key), unique(owner_id,document_id,id),
  foreign key(owner_id,document_id) references public.documents(owner_id,id),
  foreign key(owner_id,document_id,variant_id) references public.variants(owner_id,document_id,id),
  foreign key(owner_id,document_id,input_version_id) references public.versions(owner_id,document_id,id),
  check ((status = 'running') = (lease_token is not null)), check ((lease_token is null) = (lease_until is null)),
  check ((status in ('succeeded','failed')) = (completed_at is not null)), check ((status = 'failed') = (error_code is not null))
);
create table public.analyses (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null, document_id uuid not null, input_version_id uuid not null,
  job_id uuid not null unique, method_version text not null, score numeric not null check (score between 0 and 100),
  criteria jsonb not null, findings jsonb not null, limitations text[] not null, created_at timestamptz not null default now(),
  unique(job_id,id), foreign key(owner_id,document_id,input_version_id) references public.versions(owner_id,document_id,id),
  foreign key(owner_id,document_id,job_id) references public.jobs(owner_id,document_id,id)
);
create table public.job_results (
  job_id uuid primary key references public.jobs(id), analysis_id uuid not null unique,
  foreign key(job_id,analysis_id) references public.analyses(job_id,id)
);
create table public.credit_lots (
  id uuid primary key default gen_random_uuid(), wallet_id uuid not null references public.wallets(id),
  origin text not null check (origin in ('welcome','admin_grant')), initial_quantity bigint not null check (initial_quantity > 0),
  consumption_class text not null check (consumption_class in ('gift','purchased')), created_at timestamptz not null default now(), unique(wallet_id,id),
  check (origin <> 'welcome' or (initial_quantity = 20 and consumption_class = 'gift'))
);
create unique index credit_lots_welcome on public.credit_lots(wallet_id) where origin='welcome';
create table public.credit_movements (
  id uuid primary key default gen_random_uuid(), wallet_id uuid not null, lot_id uuid not null, delta bigint not null check (delta <> 0),
  kind text not null check (kind in ('grant','consume','refund_revoke','admin_adjust')), operation_key text not null unique,
  job_id uuid references public.jobs(id), reason_code text not null, created_at timestamptz not null default now(),
  foreign key(wallet_id,lot_id) references public.credit_lots(wallet_id,id)
);
create table public.credit_reservations (
  id uuid primary key default gen_random_uuid(), wallet_id uuid not null references public.wallets(id), job_id uuid unique references public.jobs(id),
  operation_key text not null unique, quantity bigint not null check (quantity > 0),
  state text not null default 'held' check (state in ('held','captured','released')), resolved_at timestamptz,
  created_at timestamptz not null default now(), unique(wallet_id,id),
  check (state <> 'held' or job_id is not null), check ((state='held') = (resolved_at is null))
);
create table public.credit_allocations (
  reservation_id uuid not null, lot_id uuid not null, wallet_id uuid not null, quantity bigint not null check (quantity > 0),
  primary key(reservation_id,lot_id), foreign key(wallet_id,reservation_id) references public.credit_reservations(wallet_id,id),
  foreign key(wallet_id,lot_id) references public.credit_lots(wallet_id,id)
);
create table model_private.mutation_receipts (
  owner_id uuid not null references public.profiles(user_id), operation text not null, request_key uuid not null,
  document_id uuid, fingerprint text not null, result jsonb not null, created_at timestamptz not null default now(),
  primary key(owner_id,operation,request_key), foreign key(owner_id,document_id) references public.documents(owner_id,id)
);
create table model_private.deleted_document_creations (
  owner_id uuid not null references public.profiles(user_id), request_key uuid not null, deleted_at timestamptz not null default now(), primary key(owner_id,request_key)
);
create table model_private.admin_roles (
  user_id uuid not null references auth.users(id), role text not null check (role in ('support','finance','catalog')), primary key(user_id,role)
);
select pgmq.create('cv_jobs');

create index documents_owner_created on public.documents(owner_id,created_at,id);
create index variants_owner_created on public.variants(owner_id,created_at,id);
create index versions_owner_created on public.versions(owner_id,created_at,id);
create index jobs_owner_created on public.jobs(owner_id,created_at,id);
create index jobs_active on public.jobs(deadline_at,lease_until,id) where status in ('queued','running');
create index movements_wallet on public.credit_movements(wallet_id,lot_id);
create index reservations_wallet on public.credit_reservations(wallet_id,state);
create index allocations_lot on public.credit_allocations(lot_id);

create function model_private.active_owner() returns uuid language plpgsql security definer set search_path='' as $$
declare v_owner uuid := auth.uid();
begin
  perform 1 from public.profiles where user_id=v_owner and state='active' for update;
  if not found then raise exception 'account_inactive'; end if;
  return v_owner;
end $$;
create function model_private.owns_document(p_owner uuid,p_document uuid) returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.profiles p join public.documents d on d.owner_id=p.user_id
    where p_owner=auth.uid() and p.user_id=p_owner and p.state='active' and d.id=p_document and d.state='active');
$$;
create function model_private.lock_document(p_owner uuid,p_document uuid) returns void language plpgsql set search_path='' as $$
begin
  perform 1 from public.documents where id=p_document and owner_id=p_owner and state='active' for update;
  if not found then raise exception 'not_found'; end if;
end $$;
create function model_private.fingerprint(p_input jsonb) returns text language sql immutable set search_path='' as $$
  select encode(sha256(convert_to(p_input::text,'UTF8')),'hex');
$$;
create function model_private.receipt(p_owner uuid,p_operation text,p_key uuid,p_input jsonb) returns jsonb language plpgsql set search_path='' as $$
declare r model_private.mutation_receipts;
begin
  if p_key is null then raise exception 'invalid_input'; end if;
  select * into r from model_private.mutation_receipts where owner_id=p_owner and operation=p_operation and request_key=p_key;
  if found then
    if r.fingerprint <> model_private.fingerprint(p_input) then raise exception 'idempotency_conflict'; end if;
    return r.result;
  end if;
  return null;
end $$;
create function model_private.record_receipt(p_owner uuid,p_operation text,p_key uuid,p_input jsonb,p_result jsonb,p_document uuid default null) returns jsonb language plpgsql set search_path='' as $$
begin
  insert into model_private.mutation_receipts(owner_id,operation,request_key,document_id,fingerprint,result)
    values(p_owner,p_operation,p_key,p_document,model_private.fingerprint(p_input),p_result);
  return p_result;
end $$;

create or replace function model_private.valid_content(p_content jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare c jsonb; s jsonb; item jsonb; entry record; shape jsonb; ids text[] := '{}'; ident text; val jsonb;
  shapes constant jsonb := '{
    "experience":{"title":"nullable","organization":"nullable","location":"nullable","startDate":"nullable","endDate":"nullable","current":"boolean","description":"string","highlights":"strings"},
    "education":{"qualification":"nullable","institution":"nullable","location":"nullable","startDate":"nullable","endDate":"nullable","current":"boolean","description":"string"},
    "skills":{"name":"name","level":"nullable"},"languages":{"name":"name","level":"nullable"},
    "certifications":{"name":"name","issuer":"nullable","date":"nullable","url":"url","description":"string"},
    "projects":{"name":"name","role":"nullable","startDate":"nullable","endDate":"nullable","url":"url","description":"string","highlights":"strings"},
    "custom":{"title":"nullable","body":"string"}}';
begin
  if p_content is null or jsonb_typeof(p_content)<>'object' or not p_content ?& array['schemaVersion','contact','headline','summary','sections']
    or (p_content-array['schemaVersion','contact','headline','summary','sections'])<>'{}'::jsonb or p_content->'schemaVersion'<>'1'::jsonb
    or jsonb_typeof(p_content->'headline')<>'string' or jsonb_typeof(p_content->'summary')<>'string'
    or jsonb_typeof(p_content->'sections')<>'array' or octet_length(p_content::text)>1048576 then return false; end if;
  c:=p_content->'contact';
  if jsonb_typeof(c)<>'object' or not c ?& array['fullName','email','phone','location','links'] or c-array['fullName','email','phone','location','links']<>'{}'::jsonb
    or jsonb_typeof(c->'links')<>'array' then return false; end if;
  foreach ident in array array['fullName','email','phone','location'] loop
    if jsonb_typeof(c->ident) not in ('string','null') then return false; end if;
  end loop;
  for item in select value from jsonb_array_elements(c->'links') loop
    if jsonb_typeof(item)<>'object' or not item ?& array['id','label','url'] or item-array['id','label','url']<>'{}'::jsonb
      or jsonb_typeof(item->'label')<>'string' or jsonb_typeof(item->'url')<>'string' or item->>'url' !~* '^https?://[^[:space:]/]+' then return false; end if;
    ident:=lower(item->>'id');
    if ident is null or ident !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or ident=any(ids) then return false; end if;
    ids:=array_append(ids,ident);
  end loop;
  for s in select value from jsonb_array_elements(p_content->'sections') loop
    if jsonb_typeof(s)<>'object' or not s ?& array['id','kind','title','items'] or s-array['id','kind','title','items']<>'{}'::jsonb
      or jsonb_typeof(s->'title')<>'string' or jsonb_typeof(s->'kind')<>'string' or not shapes ? (s->>'kind') or jsonb_typeof(s->'items')<>'array' then return false; end if;
    ident:=lower(s->>'id');
    if ident is null or ident !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or ident=any(ids) then return false; end if;
    ids:=array_append(ids,ident); shape:=shapes->(s->>'kind');
    for item in select value from jsonb_array_elements(s->'items') loop
      if jsonb_typeof(item)<>'object' or not item ? 'id' or (select count(*) from jsonb_object_keys(item))<>(select count(*)+1 from jsonb_object_keys(shape)) then return false; end if;
      ident:=lower(item->>'id');
      if ident is null or ident !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' or ident=any(ids) then return false; end if;
      ids:=array_append(ids,ident);
      for entry in select key,value from jsonb_each_text(shape) loop
        if not item ? entry.key then return false; end if; val:=item->entry.key;
        case entry.value
          when 'nullable' then if jsonb_typeof(val) not in ('string','null') then return false; end if;
          when 'url' then if val<>'null'::jsonb and (jsonb_typeof(val)<>'string' or item->>entry.key !~* '^https?://[^[:space:]/]+') then return false; end if;
          when 'name' then if jsonb_typeof(val)<>'string' or btrim(item->>entry.key)='' then return false; end if;
          when 'strings' then
            if jsonb_typeof(val)<>'array' then return false; end if;
            if exists(select 1 from jsonb_array_elements(val) a where jsonb_typeof(a)<>'string') then return false; end if;
          else if jsonb_typeof(val)<>entry.value then return false; end if;
        end case;
      end loop;
    end loop;
  end loop;
  return true;
exception when others then return false;
end $$;

alter table public.versions add check (model_private.valid_content(content));
alter table public.drafts add check (model_private.valid_content(content));

create function public.ensure_account(p_locale text,p_key uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare o uuid := auth.uid(); w public.wallets; l uuid; verified boolean; r jsonb;
begin
  if o is null or p_key is null or p_locale is null or p_locale not in ('fr','en') then raise exception 'invalid_input'; end if;
  -- Serialize first initialization before the profile exists, without inverting Auth/profile locks.
  perform pg_advisory_xact_lock(hashtextextended('model-account:'||o::text,0));
  if not exists(select 1 from auth.users where id=o) then raise exception 'account_inactive'; end if;
  insert into public.profiles(user_id,locale) values(o,p_locale) on conflict(user_id) do nothing;
  perform model_private.active_owner();
  select email_confirmed_at is not null into verified from auth.users where id=o;
  r := model_private.receipt(o,'ensure_account',p_key,jsonb_build_object('locale',p_locale));
  if r is not null then return r; end if;
  insert into public.wallets(user_id) values(o) on conflict(user_id) do nothing;
  select * into w from public.wallets where user_id=o for update;
  if verified and not exists(select 1 from public.credit_lots where wallet_id=w.id and origin='welcome') then
    insert into public.credit_lots(wallet_id,origin,initial_quantity,consumption_class) values(w.id,'welcome',20,'gift') returning id into l;
    insert into public.credit_movements(wallet_id,lot_id,delta,kind,operation_key,reason_code)
      values(w.id,l,20,'grant','welcome:'||w.id,'email_verified');
  end if;
  return model_private.record_receipt(o,'ensure_account',p_key,jsonb_build_object('locale',p_locale),
    jsonb_build_object('profileId',o,'walletId',w.id,'bonus',case when verified then 'granted' else 'email_unverified' end));
end $$;
create function public.create_document(p_name text,p_language text,p_key uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare o uuid := model_private.active_owner(); d uuid; v uuid; r jsonb; args jsonb := jsonb_build_object('name',p_name,'language',p_language);
begin
  if exists(select 1 from model_private.deleted_document_creations where owner_id=o and request_key=p_key) then raise exception 'resource_deleted'; end if;
  r := model_private.receipt(o,'create_document',p_key,args); if r is not null then return r; end if;
  if p_name is null or btrim(p_name)='' or p_language is null or p_language not in ('fr','en') then raise exception 'invalid_input'; end if;
  insert into public.documents(owner_id,name) values(o,p_name) returning id into d;
  insert into public.variants(owner_id,document_id,name,language,kind) values(o,d,p_name,p_language,'general') returning id into v;
  insert into public.drafts(owner_id,document_id,variant_id,content,settings) values(o,d,v,
    '{"schemaVersion":1,"contact":{"fullName":null,"email":null,"phone":null,"location":null,"links":[]},"headline":"","summary":"","sections":[]}', '{}');
  return model_private.record_receipt(o,'create_document',p_key,args,jsonb_build_object('documentId',d,'variantId',v,'revision','0'),d);
end $$;

create function model_private.validate_presentation(p_template uuid,p_settings jsonb) returns void language plpgsql set search_path='' as $$
begin
  -- This first slice recognizes only the synthetic, empty settings contract.
  -- Future renderers must register their validators before they can be selected.
  perform 1 from public.template_revisions r join public.templates t on t.id=r.template_id
    where r.id=p_template and r.state='published' and t.enabled and r.renderer_key='validation'
    and r.renderer_version='1' and r.settings_schema='{"type":"object","additionalProperties":false}'::jsonb;
  if not found or p_settings is distinct from '{}'::jsonb then raise exception 'invalid_presentation'; end if;
end $$;
create function public.save_draft(p_variant uuid,p_content jsonb,p_template uuid,p_settings jsonb,p_revision bigint,p_key uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare o uuid := model_private.active_owner(); v public.variants; d public.drafts; r jsonb;
  args jsonb := jsonb_build_array(p_variant,p_content,p_template,p_settings,p_revision);
begin
  select * into v from public.variants where id=p_variant and owner_id=o;
  if not found then raise exception 'not_found'; end if;
  perform model_private.lock_document(o,v.document_id);
  perform 1 from public.variants where id=v.id for update;
  r := model_private.receipt(o,'save_draft',p_key,args); if r is not null then return r; end if;
  select * into d from public.drafts where variant_id=v.id;
  if p_revision is distinct from d.revision then raise exception 'draft_conflict'; end if;
  if not model_private.valid_content(p_content) then raise exception 'invalid_content'; end if;
  perform model_private.validate_presentation(p_template,p_settings);
  update public.drafts set content=p_content,template_revision_id=p_template,settings=p_settings,revision=revision+1,updated_at=now() where id=d.id;
  return model_private.record_receipt(o,'save_draft',p_key,args,jsonb_build_object('revision',(d.revision+1)::text),v.document_id);
end $$;
create function public.publish_draft(p_variant uuid,p_revision bigint,p_current uuid,p_key uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare o uuid := model_private.active_owner(); v public.variants; d public.drafts; r jsonb; vid uuid; n bigint;
  args jsonb := jsonb_build_array(p_variant,p_revision,p_current);
begin
  select * into v from public.variants where id=p_variant and owner_id=o;
  if not found then raise exception 'not_found'; end if;
  perform model_private.lock_document(o,v.document_id);
  select * into v from public.variants where id=v.id for update;
  r := model_private.receipt(o,'publish_draft',p_key,args); if r is not null then return r; end if;
  select * into d from public.drafts where variant_id=v.id;
  if p_revision is distinct from d.revision then raise exception 'draft_conflict'; end if;
  if p_current is distinct from v.current_version_id then raise exception 'version_conflict'; end if;
  perform model_private.validate_presentation(d.template_revision_id,d.settings);
  select coalesce(max(number),0)+1 into n from public.versions where variant_id=v.id;
  insert into public.versions(owner_id,document_id,variant_id,number,source_version_id,origin,content,template_revision_id,settings)
    values(o,v.document_id,v.id,n,d.base_version_id,'manual',d.content,d.template_revision_id,d.settings) returning id into vid;
  update public.variants set current_version_id=vid,updated_at=now() where id=v.id;
  update public.drafts set base_version_id=vid,revision=revision+1,updated_at=now() where id=d.id;
  return model_private.record_receipt(o,'publish_draft',p_key,args,jsonb_build_object('versionId',vid,'revision',(d.revision+1)::text,'number',n::text),v.document_id);
end $$;

create function model_private.lot_available(p_lot uuid) returns bigint language sql stable set search_path='' as $$
  select coalesce((select sum(delta) from public.credit_movements where lot_id=p_lot),0)::bigint
    - coalesce((select sum(a.quantity) from public.credit_allocations a join public.credit_reservations r on r.id=a.reservation_id where a.lot_id=p_lot and r.state='held'),0)::bigint;
$$;
create function public.start_job(p_service text,p_service_revision uuid,p_cost bigint,p_version uuid,p_key uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare o uuid := model_private.active_owner(); v public.versions; w public.wallets; s public.services; sr public.service_revisions;
  j public.jobs; r uuid; l record; remaining bigint; q bigint; args jsonb := jsonb_build_array(p_service,p_service_revision,p_cost,p_version); fp text;
begin
  if p_key is null then raise exception 'invalid_input'; end if;
  select * into v from public.versions where id=p_version and owner_id=o;
  if not found then raise exception 'not_found'; end if;
  perform model_private.lock_document(o,v.document_id);
  perform 1 from public.variants where id=v.variant_id for update;
  select * into w from public.wallets where user_id=o for update;
  if not found then raise exception 'account_inactive'; end if;
  fp := model_private.fingerprint(args);
  select * into j from public.jobs where owner_id=o and request_key=p_key;
  if found then
    if j.request_fingerprint<>fp then raise exception 'idempotency_conflict'; end if;
    return jsonb_build_object('jobId',j.id);
  end if;
  select * into s from public.services where code=p_service;
  if not found or not s.enabled then raise exception 'service_disabled'; end if;
  if p_service_revision is distinct from s.current_revision_id then raise exception 'price_changed'; end if;
  select * into sr from public.service_revisions where id=s.current_revision_id;
  if p_cost is distinct from sr.cost_credits then raise exception 'price_changed'; end if;
  if p_service <> 'ats' or sr.input_contract <> 'validation_cv_v1' or sr.result_contract <> 'validation_ats_v1' or sr.cost_credits<=0 then raise exception 'service_disabled'; end if;
  if w.state <> 'active' then raise exception 'wallet_blocked'; end if;
  if (select coalesce(sum(model_private.lot_available(id)),0) from public.credit_lots where wallet_id=w.id) < p_cost then raise exception 'insufficient_credits'; end if;
  insert into public.jobs(owner_id,document_id,variant_id,input_version_id,service_revision_id,request_key,request_fingerprint,deadline_at)
    values(o,v.document_id,v.variant_id,v.id,sr.id,p_key,fp,clock_timestamp()+make_interval(secs=>sr.deadline_seconds)) returning * into j;
  insert into public.credit_reservations(wallet_id,job_id,operation_key,quantity) values(w.id,j.id,'job:'||j.id,p_cost) returning id into r;
  remaining := p_cost;
  for l in select id from public.credit_lots where wallet_id=w.id order by case consumption_class when 'gift' then 0 else 1 end,created_at,id loop
    q := least(remaining,model_private.lot_available(l.id));
    if q>0 then insert into public.credit_allocations(reservation_id,lot_id,wallet_id,quantity) values(r,l.id,w.id,q); remaining := remaining-q; end if;
    exit when remaining=0;
  end loop;
  if remaining<>0 then raise exception 'insufficient_credits'; end if;
  perform pgmq.send('cv_jobs',jsonb_build_object('version',1,'jobId',j.id));
  return jsonb_build_object('jobId',j.id);
end $$;

-- All process mutations use the same profile/document/variant/wallet/job lock order.
-- Suspended profiles do not stop settlement of work already reserved.
create function model_private.lock_job(p_job uuid) returns public.jobs language plpgsql set search_path='' as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id=p_job;
  if not found then raise exception 'not_found'; end if;
  perform 1 from public.profiles where user_id=j.owner_id for update;
  perform 1 from public.documents where id=j.document_id for update;
  perform 1 from public.variants where id=j.variant_id for update;
  perform 1 from public.wallets where user_id=j.owner_id for update;
  select * into j from public.jobs where id=p_job for update;
  return j;
end $$;
create function model_private.archive_job_messages(p_job uuid) returns void language plpgsql set search_path='' as $$
declare m record;
begin
  for m in select msg_id from pgmq.q_cv_jobs where message->>'jobId'=p_job::text loop perform pgmq.archive('cv_jobs',m.msg_id); end loop;
end $$;
create function model_private.release_job(p_job uuid,p_reason text) returns void language plpgsql set search_path='' as $$
begin
  update public.credit_reservations set state='released',resolved_at=clock_timestamp() where job_id=p_job and state='held';
  update public.jobs set status='failed',error_code=p_reason,completed_at=clock_timestamp(),lease_token=null,lease_until=null where id=p_job and status in ('queued','running');
  perform model_private.archive_job_messages(p_job);
end $$;
create function model_private.read_message() returns table(msg_id bigint,message jsonb) language sql security definer set search_path='' as $$
  select msg_id,message from pgmq.read('cv_jobs',60,1);
$$;
create function model_private.claim_job(p_job uuid) returns jsonb language plpgsql security definer set search_path='' as $$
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
    'inputContract',sr.input_contract,'resultContract',sr.result_contract,'content',(select content from public.versions where id=j.input_version_id));
end $$;
create function model_private.renew_job(p_job uuid,p_token uuid) returns timestamptz language plpgsql security definer set search_path='' as $$
declare j public.jobs := model_private.lock_job(p_job); seconds integer; until_at timestamptz;
begin
  if j.status<>'running' or j.lease_token is distinct from p_token or j.lease_until<=clock_timestamp() then raise exception 'stale_lease'; end if;
  if j.deadline_at<=clock_timestamp() then raise exception 'deadline_exceeded'; end if;
  select lease_seconds into seconds from public.service_revisions where id=j.service_revision_id;
  until_at := least(j.deadline_at,clock_timestamp()+make_interval(secs=>seconds));
  update public.jobs set lease_until=until_at where id=j.id; return until_at;
end $$;
create function model_private.complete_job(p_job uuid,p_token uuid,p_result jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.jobs := model_private.lock_job(p_job); sr public.service_revisions; aid uuid; r public.credit_reservations;
begin
  if j.status in ('succeeded','failed') then return jsonb_build_object('status',j.status); end if;
  if j.status<>'running' or j.lease_token is distinct from p_token or j.lease_until<=clock_timestamp() then raise exception 'stale_lease'; end if;
  if j.deadline_at<=clock_timestamp() then raise exception 'deadline_exceeded'; end if;
  select * into sr from public.service_revisions where id=j.service_revision_id;
  -- This validator is intentionally synthetic. It cannot accept an actual ATS result.
  if sr.result_contract<>'validation_ats_v1' or p_result is distinct from '{"methodVersion":"validation_v1","score":0,"criteria":[],"findings":[],"limitations":["Synthetic persistence validation only"]}'::jsonb then raise exception 'invalid_result'; end if;
  select * into r from public.credit_reservations where job_id=j.id and state='held' for update;
  if not found then raise exception 'invalid_reservation'; end if;
  insert into public.analyses(owner_id,document_id,input_version_id,job_id,method_version,score,criteria,findings,limitations)
    values(j.owner_id,j.document_id,j.input_version_id,j.id,'validation_v1',0,'[]','[]',array['Synthetic persistence validation only']) returning id into aid;
  insert into public.job_results(job_id,analysis_id) values(j.id,aid);
  insert into public.credit_movements(wallet_id,lot_id,delta,kind,operation_key,job_id,reason_code)
    select r.wallet_id,a.lot_id,-a.quantity,'consume','capture:'||r.operation_key||':'||a.lot_id,j.id,'result_available' from public.credit_allocations a where a.reservation_id=r.id;
  update public.credit_reservations set state='captured',resolved_at=clock_timestamp() where id=r.id;
  update public.jobs set status='succeeded',completed_at=clock_timestamp(),lease_token=null,lease_until=null where id=j.id;
  perform model_private.archive_job_messages(j.id);
  return jsonb_build_object('status','succeeded');
end $$;
create function model_private.fail_attempt(p_job uuid,p_token uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.jobs := model_private.lock_job(p_job); sr public.service_revisions;
begin
  if j.status in ('succeeded','failed') then return jsonb_build_object('status',j.status); end if;
  if j.status<>'running' or j.lease_token is distinct from p_token or j.lease_until<=clock_timestamp() then raise exception 'stale_lease'; end if;
  select * into sr from public.service_revisions where id=j.service_revision_id;
  if j.deadline_at<=clock_timestamp() or j.attempt_count>=sr.max_attempts then
    perform model_private.release_job(j.id,case when j.deadline_at<=clock_timestamp() then 'deadline_exceeded' else 'attempts_exhausted' end);
  else
    update public.jobs set status='queued',lease_token=null,lease_until=null where id=j.id;
    perform model_private.archive_job_messages(j.id);
    perform pgmq.send('cv_jobs',jsonb_build_object('version',1,'jobId',j.id));
  end if;
  return jsonb_build_object('status',(select status from public.jobs where id=j.id));
end $$;
create function model_private.reconcile_jobs(p_after uuid default null,p_limit integer default 20) returns jsonb language plpgsql security definer set search_path='' as $$
declare row record; j public.jobs; sr public.service_revisions; last_id uuid; count_rows integer := 0;
begin
  if p_limit is null or p_limit<1 or p_limit>100 then raise exception 'invalid_input'; end if;
  -- A call processes one owner's locks at a time; runner invokes each target in its own transaction.
  -- Ordered profile/document locks across a batch avoid inconsistent acquisition order.
  for row in select distinct owner_id from public.jobs where status in ('queued','running') and (p_after is null or id>p_after) order by owner_id loop
    perform 1 from public.profiles where user_id=row.owner_id for update;
  end loop;
  for row in select distinct document_id from public.jobs where status in ('queued','running') and (p_after is null or id>p_after) order by document_id loop
    perform 1 from public.documents where id=row.document_id for update;
  end loop;
  for row in select distinct variant_id from public.jobs where status in ('queued','running') and (p_after is null or id>p_after) order by variant_id loop
    perform 1 from public.variants where id=row.variant_id for update;
  end loop;
  for row in select distinct w.id from public.wallets w join public.jobs j on j.owner_id=w.user_id where j.status in ('queued','running') and (p_after is null or j.id>p_after) order by w.id loop
    perform 1 from public.wallets where id=row.id for update;
  end loop;
  for row in select id from public.jobs where status in ('queued','running') and (p_after is null or id>p_after) order by id limit p_limit loop
    j := model_private.lock_job(row.id); last_id:=j.id; count_rows:=count_rows+1;
    if j.status in ('succeeded','failed') then continue; end if;
    select * into sr from public.service_revisions where id=j.service_revision_id;
    if j.deadline_at<=clock_timestamp() then perform model_private.release_job(j.id,'deadline_exceeded');
    elsif j.lease_until is null or j.lease_until<=clock_timestamp() then
      if j.attempt_count>=sr.max_attempts then perform model_private.release_job(j.id,'attempts_exhausted');
      else
        update public.jobs set status='queued',lease_token=null,lease_until=null where id=j.id;
        if not exists(select 1 from pgmq.q_cv_jobs where message->>'jobId'=j.id::text) then
          perform pgmq.send('cv_jobs',jsonb_build_object('version',1,'jobId',j.id));
        end if;
      end if;
    end if;
  end loop;
  return jsonb_build_object('cursor',case when count_rows=p_limit then last_id else null end,'count',count_rows);
end $$;

-- Explicit, narrow grants. No direct table writes, including for the process role.
do $$ declare t text; begin
  foreach t in array array['profiles','documents','variants','templates','template_revisions','versions','drafts','wallets','services','service_revisions','jobs','analyses','job_results','credit_lots','credit_movements','credit_reservations','credit_allocations'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated,foundation_worker',t);
  end loop;
end $$;
revoke all on all tables in schema model_private from public,anon,authenticated,foundation_worker;
revoke all on pgmq.q_cv_jobs,pgmq.a_cv_jobs from public,anon,authenticated,foundation_worker;
revoke execute on all functions in schema model_private from public,anon,authenticated,foundation_worker;
revoke execute on function public.ensure_account(text,uuid),public.create_document(text,text,uuid),public.save_draft(uuid,jsonb,uuid,jsonb,bigint,uuid),public.publish_draft(uuid,bigint,uuid,uuid),public.start_job(text,uuid,bigint,uuid,uuid) from public,anon,authenticated,foundation_worker;
grant execute on function public.ensure_account(text,uuid),public.create_document(text,text,uuid),public.save_draft(uuid,jsonb,uuid,jsonb,bigint,uuid),public.publish_draft(uuid,bigint,uuid,uuid),public.start_job(text,uuid,bigint,uuid,uuid) to authenticated;
grant execute on function model_private.read_message(),model_private.claim_job(uuid),model_private.renew_job(uuid,uuid),model_private.complete_job(uuid,uuid,jsonb),model_private.fail_attempt(uuid,uuid),model_private.reconcile_jobs(uuid,integer) to foundation_worker;

-- Owner reads remain filtered after suspension or document deletion.
grant usage on schema model_private to authenticated;
grant execute on function model_private.owns_document(uuid,uuid) to authenticated;
create policy own_profile on public.profiles for select to authenticated using(user_id=(select auth.uid()) and state='active');
create policy own_document on public.documents for select to authenticated using(model_private.owns_document((select auth.uid()),id));
do $$ declare t text; begin
  foreach t in array array['variants','versions','drafts','analyses'] loop
    execute format('create policy own_content on public.%I for select to authenticated using(owner_id=(select auth.uid()) and model_private.owns_document((select auth.uid()),document_id))',t);
  end loop;
end $$;
grant select on public.profiles,public.documents,public.variants,public.versions,public.drafts,public.analyses to authenticated;
-- A technical job read excludes private results, leases and input content.
create function public.read_job(p_job uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id=p_job and owner_id=auth.uid() and model_private.owns_document(auth.uid(),document_id);
  if not found then raise exception 'not_found'; end if;
  return jsonb_build_object('id',j.id,'status',j.status,'attemptCount',j.attempt_count,'createdAt',j.created_at,'completedAt',j.completed_at,'errorCode',j.error_code);
end $$;
revoke execute on function public.read_job(uuid) from public,anon,foundation_worker;
grant execute on function public.read_job(uuid) to authenticated;
