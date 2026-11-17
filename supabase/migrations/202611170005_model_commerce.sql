-- Commercial persistence remains disabled until a catalog and a trusted adapter are configured.
do $$ begin
  if not exists(select 1 from pg_roles where rolname='model_payment_adapter') then
    create role model_payment_adapter nologin;
  end if;
end $$;
grant model_payment_adapter to postgres;

create table public.packs (
  id uuid primary key default gen_random_uuid(), code text not null unique,
  name_fr text not null, name_en text not null, enabled boolean not null default false,
  current_revision_id uuid, created_at timestamptz not null default now()
);
create table public.pack_revisions (
  id uuid primary key default gen_random_uuid(), pack_id uuid not null references public.packs(id),
  number bigint not null check(number>0), credits bigint not null check(credits>0),
  amount_minor bigint not null check(amount_minor>0), currency text not null check(currency ~ '^[A-Z]{3}$'),
  currency_exponent integer not null check(currency_exponent between 0 and 3),
  created_at timestamptz not null default now(), unique(pack_id,number), unique(pack_id,id)
);
alter table public.packs add foreign key(id,current_revision_id) references public.pack_revisions(pack_id,id);
create table public.purchases (
  id uuid primary key default gen_random_uuid(), wallet_id uuid not null references public.wallets(id),
  pack_revision_id uuid not null references public.pack_revisions(id), request_key uuid not null,
  request_fingerprint text not null, credits bigint not null check(credits>0),
  amount_minor bigint not null check(amount_minor>0), currency text not null check(currency ~ '^[A-Z]{3}$'),
  currency_exponent integer not null check(currency_exponent between 0 and 3),
  state text not null default 'pending' check(state in ('pending','paid','partially_refunded','refunded')),
  created_at timestamptz not null default now(), unique(wallet_id,request_key), unique(wallet_id,id)
);
create table public.payments (
  id uuid primary key default gen_random_uuid(), purchase_id uuid not null references public.purchases(id),
  provider text not null check(length(btrim(provider))>0),
  provider_account text not null check(length(btrim(provider_account))>0),
  external_payment_id text not null check(length(btrim(external_payment_id))>0),
  expected_amount_minor bigint not null check(expected_amount_minor>0),
  expected_currency text not null check(expected_currency ~ '^[A-Z]{3}$'),
  registration_key uuid not null unique,
  status text not null default 'pending' check(status in ('pending','failed','confirmed')),
  confirmed_at timestamptz, created_at timestamptz not null default now(),
  unique(provider,provider_account,external_payment_id), unique(purchase_id,id),
  check((status='confirmed')=(confirmed_at is not null))
);
create table public.payment_events (
  id uuid primary key default gen_random_uuid(), payment_id uuid references public.payments(id),
  provider text not null, provider_account text not null, external_event_id text not null,
  external_payment_id text not null, external_purchase_ref text,
  event_type text not null check(event_type in ('confirmed','failed')),
  amount_minor bigint not null check(amount_minor>0), currency text not null check(currency ~ '^[A-Z]{3}$'),
  payload_fingerprint text not null, received_at timestamptz not null default now(),
  processing_state text not null default 'received' check(processing_state in ('received','applied','review')),
  reason_code text, unique(provider,provider_account,external_event_id)
);
create table model_private.payment_adapter_accounts (
  provider text not null, provider_account text not null, actor_ref uuid not null,
  enabled boolean not null default false, primary key(provider,provider_account)
);

alter table public.credit_lots drop constraint credit_lots_origin_check;
alter table public.credit_lots add constraint credit_lots_origin_check check(origin in ('welcome','purchase','admin_grant'));
alter table public.credit_lots add column purchase_id uuid unique references public.purchases(id);
alter table public.credit_lots add column funding_payment_id uuid unique;
alter table public.credit_lots add constraint credit_lots_purchase_source check(
  (origin='purchase' and purchase_id is not null and funding_payment_id is not null and consumption_class='purchased') or
  (origin<>'purchase' and purchase_id is null and funding_payment_id is null)
);
alter table public.credit_lots add foreign key(purchase_id,funding_payment_id) references public.payments(purchase_id,id);

create index purchases_wallet_created on public.purchases(wallet_id,created_at,id);
create index payments_purchase on public.payments(purchase_id);
create index payment_events_review on public.payment_events(processing_state,received_at,id) where processing_state='review';
create trigger immutable_pack_revision before update on public.pack_revisions for each row execute function model_private.immutable_row();

do $$ declare t text; begin
  foreach t in array array['packs','pack_revisions','purchases','payments','payment_events'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated,foundation_worker,model_payment_adapter',t);
  end loop;
end $$;
revoke all on model_private.payment_adapter_accounts from public,anon,authenticated,foundation_worker,model_payment_adapter;

create function public.create_purchase(p_revision uuid,p_amount bigint,p_currency text,p_credits bigint,p_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o uuid := model_private.active_owner(); w public.wallets; pack public.packs; rev public.pack_revisions;
  prior public.purchases; purchase_id uuid;
  fp text := model_private.fingerprint(jsonb_build_array(p_revision,p_amount,p_currency,p_credits));
begin
  if p_key is null then raise exception 'invalid_input'; end if;
  select * into w from public.wallets where user_id=o for update;
  if not found or w.state<>'active' then raise exception 'wallet_blocked'; end if;
  select * into prior from public.purchases where wallet_id=w.id and request_key=p_key;
  if found then
    if prior.request_fingerprint<>fp then raise exception 'idempotency_conflict'; end if;
    return jsonb_build_object('purchaseId',prior.id,'state',prior.state);
  end if;
  select * into rev from public.pack_revisions where id=p_revision;
  if not found then raise exception 'pack_changed'; end if;
  select * into pack from public.packs where id=rev.pack_id;
  if not pack.enabled then raise exception 'pack_disabled'; end if;
  if pack.current_revision_id is distinct from rev.id or p_amount is distinct from rev.amount_minor
    or p_currency is distinct from rev.currency or p_credits is distinct from rev.credits then raise exception 'pack_changed'; end if;
  insert into public.purchases(wallet_id,pack_revision_id,request_key,request_fingerprint,credits,amount_minor,currency,currency_exponent)
    values(w.id,rev.id,p_key,fp,rev.credits,rev.amount_minor,rev.currency,rev.currency_exponent) returning id into purchase_id;
  return jsonb_build_object('purchaseId',purchase_id,'state','pending');
end $$;

create function model_private.apply_payment_event_row(p_event uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e public.payment_events; pay public.payments; buy public.purchases; wallet public.wallets;
  funding uuid; lot uuid;
begin
  select * into e from public.payment_events where id=p_event for update;
  if e.processing_state='applied' then return jsonb_build_object('state','applied','paymentId',e.payment_id); end if;
  select * into pay from public.payments where provider=e.provider and provider_account=e.provider_account
    and external_payment_id=e.external_payment_id;
  if not found then
    update public.payment_events set processing_state='review',reason_code='payment_unbound' where id=e.id;
    return jsonb_build_object('state','review','reason','payment_unbound');
  end if;
  select * into buy from public.purchases where id=pay.purchase_id;
  select * into wallet from public.wallets where id=buy.wallet_id for update;
  perform 1 from public.purchases where id=buy.id for update;
  perform 1 from public.payments where id=pay.id for update;
  update public.payment_events set payment_id=pay.id where id=e.id;
  if e.amount_minor<>pay.expected_amount_minor or e.currency<>pay.expected_currency
    or (e.external_purchase_ref is not null and e.external_purchase_ref<>buy.id::text) then
    update public.payment_events set processing_state='review',reason_code='payment_mismatch' where id=e.id;
    return jsonb_build_object('state','review','reason','payment_mismatch');
  end if;
  if e.event_type='failed' then
    if pay.status='pending' then update public.payments set status='failed' where id=pay.id; end if;
  else
    if pay.status<>'confirmed' then
      update public.payments set status='confirmed',confirmed_at=clock_timestamp() where id=pay.id;
    end if;
    select funding_payment_id into funding from public.credit_lots where purchase_id=buy.id;
    if funding is null then
      insert into public.credit_lots(wallet_id,origin,purchase_id,funding_payment_id,initial_quantity,consumption_class)
        values(buy.wallet_id,'purchase',buy.id,pay.id,buy.credits,'purchased') returning id into lot;
      insert into public.credit_movements(wallet_id,lot_id,delta,kind,operation_key,reason_code)
        values(buy.wallet_id,lot,buy.credits,'grant','purchase:'||buy.id,'payment_confirmed');
      update public.purchases set state='paid' where id=buy.id;
    elsif funding<>pay.id then
      -- A distinct confirmed payment is retained for audited resolution in the next commerce slice.
      update public.payment_events set processing_state='review',reason_code='excess_payment' where id=e.id;
      return jsonb_build_object('state','review','reason','excess_payment','paymentId',pay.id);
    end if;
  end if;
  update public.payment_events set processing_state='applied',reason_code=null where id=e.id;
  return jsonb_build_object('state','applied','paymentId',pay.id);
end $$;

create function model_private.register_payment_attempt(p_purchase uuid,p_provider text,p_account text,p_external text,p_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare buy public.purchases; w public.wallets; pay public.payments; existing public.payments; e record;
begin
  if p_key is null or nullif(btrim(p_external),'') is null then raise exception 'invalid_input'; end if;
  perform pg_advisory_xact_lock(hashtextextended('model-payment:'||p_provider||':'||p_account||':'||p_external,0));
  if not exists(select 1 from model_private.payment_adapter_accounts where provider=p_provider
    and provider_account=p_account and enabled) then raise exception 'provider_account_forbidden'; end if;
  select * into buy from public.purchases where id=p_purchase;
  if not found then raise exception 'not_found'; end if;
  select * into w from public.wallets where id=buy.wallet_id for update;
  perform 1 from public.purchases where id=buy.id for update;
  select * into existing from public.payments where registration_key=p_key;
  if found then
    if existing.purchase_id<>buy.id or existing.provider<>p_provider or existing.provider_account<>p_account
      or existing.external_payment_id<>p_external then raise exception 'payment_binding_conflict'; end if;
    return jsonb_build_object('paymentId',existing.id,'status',existing.status);
  end if;
  select * into existing from public.payments where provider=p_provider and provider_account=p_account and external_payment_id=p_external;
  if found then raise exception 'payment_binding_conflict'; end if;
  insert into public.payments(purchase_id,provider,provider_account,external_payment_id,expected_amount_minor,expected_currency,registration_key)
    values(buy.id,p_provider,p_account,p_external,buy.amount_minor,buy.currency,p_key) returning * into pay;
  for e in select id from public.payment_events where provider=p_provider and provider_account=p_account
    and external_payment_id=p_external and processing_state='review' order by received_at,id loop
    perform model_private.apply_payment_event_row(e.id);
  end loop;
  return jsonb_build_object('paymentId',pay.id,'status',(select status from public.payments where id=pay.id));
end $$;

create function model_private.apply_payment_event(p_provider text,p_account text,p_event text,p_external text,
  p_purchase_ref text,p_type text,p_amount bigint,p_currency text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e public.payment_events; fp text;
begin
  if not exists(select 1 from model_private.payment_adapter_accounts where provider=p_provider
    and provider_account=p_account and enabled) then raise exception 'provider_account_forbidden'; end if;
  if nullif(btrim(p_event),'') is null or nullif(btrim(p_external),'') is null or p_type not in ('confirmed','failed')
    or p_amount is null or p_amount<=0 or p_currency !~ '^[A-Z]{3}$' then raise exception 'invalid_input'; end if;
  perform pg_advisory_xact_lock(hashtextextended('model-payment:'||p_provider||':'||p_account||':'||p_external,0));
  fp:=model_private.fingerprint(jsonb_build_array(p_provider,p_account,p_event,p_external,p_purchase_ref,p_type,p_amount,p_currency));
  select * into e from public.payment_events where provider=p_provider and provider_account=p_account and external_event_id=p_event;
  if found then
    if e.payload_fingerprint<>fp then raise exception 'event_conflict'; end if;
    if e.processing_state='applied' then return jsonb_build_object('state','applied','paymentId',e.payment_id); end if;
    return model_private.apply_payment_event_row(e.id);
  end if;
  insert into public.payment_events(provider,provider_account,external_event_id,external_payment_id,external_purchase_ref,
    event_type,amount_minor,currency,payload_fingerprint)
    values(p_provider,p_account,p_event,p_external,p_purchase_ref,p_type,p_amount,p_currency,fp) returning * into e;
  return model_private.apply_payment_event_row(e.id);
end $$;

revoke execute on function public.create_purchase(uuid,bigint,text,bigint,uuid) from public,anon,foundation_worker,model_payment_adapter;
grant execute on function public.create_purchase(uuid,bigint,text,bigint,uuid) to authenticated;
revoke execute on function model_private.register_payment_attempt(uuid,text,text,text,uuid),
  model_private.apply_payment_event(text,text,text,text,text,text,bigint,text),
  model_private.apply_payment_event_row(uuid) from public,anon,authenticated,foundation_worker,model_payment_adapter;
grant usage on schema model_private to model_payment_adapter;
grant execute on function model_private.register_payment_attempt(uuid,text,text,text,uuid),
  model_private.apply_payment_event(text,text,text,text,text,text,bigint,text) to model_payment_adapter;
