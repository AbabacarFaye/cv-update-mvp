-- Financial audit and refunds. Partial refund policy is deliberately not configured.
create table model_private.admin_audit (
  id uuid primary key default gen_random_uuid(), actor_kind text not null check(actor_kind in ('user','service')),
  actor_user_id uuid, actor_ref uuid not null, service_code text, source_event_id uuid references public.payment_events(id),
  action text not null, target_type text not null, target_id uuid not null,
  reason text not null check(length(btrim(reason))>0), request_key uuid not null unique,
  created_at timestamptz not null default now(),
  check((actor_kind='user' and actor_user_id is not null and service_code is null) or
        (actor_kind='service' and actor_user_id is null and service_code is not null))
);
alter table public.payment_events drop constraint payment_events_event_type_check;
alter table public.payment_events add constraint payment_events_event_type_check
  check(event_type in ('confirmed','failed','refunded'));
create table public.refunds (
  id uuid primary key default gen_random_uuid(), payment_id uuid not null references public.payments(id),
  external_refund_id text not null check(length(btrim(external_refund_id))>0),
  amount_minor bigint not null check(amount_minor>0), credits_to_revoke bigint not null check(credits_to_revoke>=0),
  policy_version text not null, audit_id uuid not null references model_private.admin_audit(id),
  state text not null check(state in ('pending','applied','review')),
  created_at timestamptz not null default now(), unique(payment_id,external_refund_id)
);
create table public.financial_incidents (
  id uuid primary key default gen_random_uuid(), wallet_id uuid not null references public.wallets(id),
  refund_id uuid references public.refunds(id), funding_payment_id uuid references public.payments(id),
  excess_payment_id uuid references public.payments(id), kind text not null check(kind in ('double_payment','consumed_refund','late_payment')),
  unrecovered_credits bigint not null default 0 check(unrecovered_credits>=0),
  state text not null default 'open' check(state in ('open','resolved')),
  resolution_code text, resolution_audit_id uuid references model_private.admin_audit(id),
  created_at timestamptz not null default now(),
  check((kind='double_payment' and funding_payment_id is not null and excess_payment_id is not null
    and funding_payment_id<>excess_payment_id and refund_id is null)
    or (kind<>'double_payment' and excess_payment_id is null))
);
create unique index incidents_refund_kind on public.financial_incidents(refund_id,kind) where refund_id is not null;
create unique index incidents_excess on public.financial_incidents(kind,excess_payment_id) where excess_payment_id is not null;
create unique index incidents_late_payment on public.financial_incidents(kind,funding_payment_id) where kind='late_payment';
create index incidents_wallet on public.financial_incidents(wallet_id,state);
create index refunds_payment on public.refunds(payment_id,created_at,id);
create index refunds_pending on public.refunds(created_at,id) where state='pending';
alter table public.credit_movements add column refund_id uuid references public.refunds(id);
alter table public.credit_movements add column audit_id uuid references model_private.admin_audit(id);
alter table public.credit_movements add constraint refund_audit_required check(kind<>'refund_revoke' or (refund_id is not null and audit_id is not null));
create trigger immutable_audit before update on model_private.admin_audit for each row execute function model_private.immutable_row();
create function model_private.check_incident_payments() returns trigger language plpgsql set search_path='' as $$
declare source_purchase uuid; excess_purchase uuid; source_wallet uuid;
begin
  if new.kind='double_payment' then
    select purchase_id into source_purchase from public.payments where id=new.funding_payment_id;
    select purchase_id into excess_purchase from public.payments where id=new.excess_payment_id;
    select wallet_id into source_wallet from public.purchases where id=source_purchase;
    if source_purchase is null or source_purchase is distinct from excess_purchase or source_wallet<>new.wallet_id
      then raise exception 'payment_binding_conflict'; end if;
  end if;
  return new;
end $$;
create trigger check_incident_payments before insert or update on public.financial_incidents
  for each row execute function model_private.check_incident_payments();
revoke execute on function model_private.check_incident_payments() from public,anon,authenticated,foundation_worker,model_payment_adapter;

do $$ declare t text; begin
  foreach t in array array['refunds','financial_incidents'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public,anon,authenticated,foundation_worker,model_payment_adapter',t);
  end loop;
end $$;
revoke all on model_private.admin_audit from public,anon,authenticated,foundation_worker,model_payment_adapter;

create function model_private.apply_refund_core(p_payment uuid,p_external text,p_amount bigint,p_reason text,
  p_actor_kind text,p_actor_ref uuid,p_service text,p_event uuid,p_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare pay public.payments; buy public.purchases; w public.wallets; lot public.credit_lots;
  existing public.refunds; audit_id uuid; refund_id uuid; target bigint; already_amount bigint; already_credits bigint;
  held bigint; balance bigint; available bigint; take bigint; missing bigint; refund_state text; policy text;
begin
  if p_key is null or p_amount is null or p_amount<=0 or nullif(btrim(p_external),'') is null
    or nullif(btrim(p_reason),'') is null then raise exception 'reason_required'; end if;
  select * into pay from public.payments where id=p_payment;
  if not found or pay.status<>'confirmed' then raise exception 'not_found'; end if;
  select * into buy from public.purchases where id=pay.purchase_id;
  select * into w from public.wallets where id=buy.wallet_id for update;
  perform 1 from public.purchases where id=buy.id for update;
  perform 1 from public.payments where id=pay.id for update;
  select * into existing from public.refunds where payment_id=pay.id and external_refund_id=p_external;
  if found then
    if existing.amount_minor<>p_amount or (select reason from model_private.admin_audit where id=existing.audit_id)<>p_reason
      then raise exception 'refund_conflict'; end if;
    return jsonb_build_object('refundId',existing.id,'state',existing.state);
  end if;
  select coalesce(sum(amount_minor),0) into already_amount from public.refunds where payment_id=pay.id;
  if already_amount+p_amount>pay.expected_amount_minor then raise exception 'refund_exceeds_payment'; end if;
  select * into lot from public.credit_lots where funding_payment_id=pay.id;
  if found then
    select coalesce(sum(credits_to_revoke),0) into already_credits from public.refunds where payment_id=pay.id;
    if p_amount=pay.expected_amount_minor-already_amount then
      target:=lot.initial_quantity-already_credits; policy:='full_payment_v1'; refund_state:='pending';
    else
      target:=0; policy:='pending_partial_policy'; refund_state:='review';
    end if;
  else
    target:=0; policy:='excess_payment_v1'; refund_state:='applied';
  end if;
  insert into model_private.admin_audit(actor_kind,actor_user_id,actor_ref,service_code,source_event_id,
    action,target_type,target_id,reason,request_key)
    values(p_actor_kind,case when p_actor_kind='user' then p_actor_ref else null end,p_actor_ref,p_service,p_event,
      'apply_refund','payment',pay.id,p_reason,p_key) returning id into audit_id;
  insert into public.refunds(payment_id,external_refund_id,amount_minor,credits_to_revoke,policy_version,audit_id,state)
    values(pay.id,p_external,p_amount,target,policy,audit_id,refund_state) returning id into refund_id;
  if refund_state='pending' then
    select coalesce(sum(a.quantity),0) into held from public.credit_allocations a
      join public.credit_reservations r on r.id=a.reservation_id where a.lot_id=lot.id and r.state='held';
    select coalesce(sum(delta),0) into balance from public.credit_movements where lot_id=lot.id;
    available:=balance-held;
    if held>0 and available<target then
      update public.wallets set state='blocked' where id=w.id and state='active';
      return jsonb_build_object('refundId',refund_id,'state','pending');
    end if;
    take:=least(target,available); missing:=target-take;
    if take>0 then
      insert into public.credit_movements(wallet_id,lot_id,delta,kind,operation_key,refund_id,audit_id,reason_code)
        values(w.id,lot.id,-take,'refund_revoke','refund:'||refund_id,refund_id,audit_id,'payment_refunded');
    end if;
    if missing>0 then
      insert into public.financial_incidents(wallet_id,refund_id,funding_payment_id,kind,unrecovered_credits)
        values(w.id,refund_id,pay.id,'consumed_refund',missing);
      update public.wallets set state='blocked' where id=w.id and state='active';
    end if;
    update public.refunds set state='applied' where id=refund_id;
    update public.purchases set state=case when already_amount+p_amount=pay.expected_amount_minor then 'refunded'
      else 'partially_refunded' end where id=buy.id;
    refund_state:='applied';
  end if;
  return jsonb_build_object('refundId',refund_id,'state',refund_state);
end $$;

create function public.apply_refund_admin(p_payment uuid,p_external text,p_amount bigint,p_reason text,p_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or not exists(select 1 from model_private.admin_roles where user_id=actor and role='finance')
    then raise exception 'forbidden'; end if;
  return model_private.apply_refund_core(p_payment,p_external,p_amount,p_reason,'user',actor,null,null,p_key);
end $$;
create function model_private.apply_refund_adapter(p_payment uuid,p_external text,p_amount bigint,
  p_reason text,p_event uuid,p_key uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare pay public.payments; actor uuid;
begin
  select * into pay from public.payments where id=p_payment;
  if not found then raise exception 'not_found'; end if;
  select actor_ref into actor from model_private.payment_adapter_accounts
    where provider=pay.provider and provider_account=pay.provider_account and enabled;
  if actor is null or p_event is null or not exists(select 1 from public.payment_events
    where id=p_event and payment_id=pay.id and event_type='refunded' and amount_minor=p_amount
      and processing_state='applied') then raise exception 'provider_account_forbidden'; end if;
  return model_private.apply_refund_core(p_payment,p_external,p_amount,
    coalesce(nullif(btrim(p_reason),''),'provider_refund'),'service',actor,pay.provider,p_event,p_key);
end $$;

create function model_private.reconcile_refunds(p_limit integer default 20) returns integer
language plpgsql security definer set search_path='' as $$
declare row record; count_rows integer:=0; lot public.credit_lots; buy public.purchases;
  held bigint; balance bigint; take bigint; missing bigint;
begin
  if p_limit is null or p_limit<1 or p_limit>100 then raise exception 'invalid_input'; end if;
  for row in select r.id,r.payment_id,r.credits_to_revoke,r.audit_id from public.refunds r
    where r.state='pending' order by r.created_at,r.id limit p_limit loop
    select * into buy from public.purchases where id=(select purchase_id from public.payments where id=row.payment_id);
    perform 1 from public.wallets where id=buy.wallet_id for update;
    perform 1 from public.refunds where id=row.id and state='pending' for update;
    if not found then continue; end if;
    select * into lot from public.credit_lots where funding_payment_id=row.payment_id;
    select coalesce(sum(a.quantity),0) into held from public.credit_allocations a
      join public.credit_reservations r on r.id=a.reservation_id where a.lot_id=lot.id and r.state='held';
    select coalesce(sum(delta),0) into balance from public.credit_movements where lot_id=lot.id;
    if held>0 and balance-held<row.credits_to_revoke then continue; end if;
    take:=least(row.credits_to_revoke,balance-held); missing:=row.credits_to_revoke-take;
    if take>0 then
      insert into public.credit_movements(wallet_id,lot_id,delta,kind,operation_key,refund_id,audit_id,reason_code)
        values(buy.wallet_id,lot.id,-take,'refund_revoke','refund:'||row.id,row.id,row.audit_id,'payment_refunded');
    end if;
    if missing>0 then
      insert into public.financial_incidents(wallet_id,refund_id,funding_payment_id,kind,unrecovered_credits)
        values(buy.wallet_id,row.id,row.payment_id,'consumed_refund',missing);
    end if;
    update public.refunds set state='applied' where id=row.id;
    update public.purchases set state='refunded' where id=buy.id;
    if missing=0 and not exists(select 1 from public.financial_incidents where wallet_id=buy.wallet_id and state='open')
      and not exists(select 1 from public.refunds r join public.payments p on p.id=r.payment_id
        join public.purchases b on b.id=p.purchase_id where b.wallet_id=buy.wallet_id and r.state='pending') then
      update public.wallets set state='active' where id=buy.wallet_id and state='blocked';
    end if;
    count_rows:=count_rows+1;
  end loop;
  return count_rows;
end $$;

-- A second confirmed payment creates a durable incident, without another credit lot.
create or replace function model_private.apply_payment_event_row(p_event uuid) returns jsonb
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
  if (e.event_type<>'refunded' and e.amount_minor<>pay.expected_amount_minor) or e.currency<>pay.expected_currency
    or (e.external_purchase_ref is not null and e.external_purchase_ref<>buy.id::text) then
    update public.payment_events set processing_state='review',reason_code='payment_mismatch' where id=e.id;
    return jsonb_build_object('state','review','reason','payment_mismatch');
  end if;
  if e.event_type='refunded' then
    update public.payment_events set processing_state='applied',reason_code=null where id=e.id;
    return jsonb_build_object('state','applied','paymentId',pay.id);
  elsif e.event_type='failed' then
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
      if wallet.state='closed' then
        insert into public.financial_incidents(wallet_id,kind,funding_payment_id)
          values(buy.wallet_id,'late_payment',pay.id) on conflict do nothing;
      end if;
    elsif funding<>pay.id then
      insert into public.financial_incidents(wallet_id,kind,funding_payment_id,excess_payment_id)
        values(buy.wallet_id,'double_payment',funding,pay.id) on conflict do nothing;
      update public.payment_events set processing_state='review',reason_code='excess_payment' where id=e.id;
      return jsonb_build_object('state','review','reason','excess_payment','paymentId',pay.id);
    end if;
  end if;
  update public.payment_events set processing_state='applied',reason_code=null where id=e.id;
  return jsonb_build_object('state','applied','paymentId',pay.id);
end $$;

create function public.adjust_credits(p_wallet uuid,p_quantity bigint,p_reason text,p_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); w public.wallets; prior model_private.admin_audit;
  lot record; remaining bigint; take bigint; available bigint; new_lot uuid; audit_id uuid;
begin
  if actor is null or not exists(select 1 from model_private.admin_roles where user_id=actor and role='finance')
    then raise exception 'forbidden'; end if;
  if p_key is null or p_quantity is null or p_quantity=0 or nullif(btrim(p_reason),'') is null then raise exception 'reason_required'; end if;
  select * into w from public.wallets where id=p_wallet for update;
  if not found or w.state='closed' then raise exception 'not_found'; end if;
  select * into prior from model_private.admin_audit where request_key=p_key;
  if found then
    if prior.action<>'adjust_credits' or prior.target_id<>p_wallet or prior.reason<>p_reason
      or (select coalesce(sum(m.delta),0) from public.credit_movements m where m.audit_id=prior.id)<>p_quantity
      then raise exception 'idempotency_conflict'; end if;
    return jsonb_build_object('auditId',prior.id,'quantity',p_quantity::text);
  end if;
  if p_quantity<0 then
    select coalesce(sum(model_private.lot_available(id)),0) into available from public.credit_lots where wallet_id=w.id;
    if available < -p_quantity then raise exception 'reserved_credits'; end if;
  end if;
  insert into model_private.admin_audit(actor_kind,actor_user_id,actor_ref,action,target_type,target_id,reason,request_key)
    values('user',actor,actor,'adjust_credits','wallet',w.id,p_reason,p_key) returning id into audit_id;
  if p_quantity>0 then
    insert into public.credit_lots(wallet_id,origin,initial_quantity,consumption_class)
      values(w.id,'admin_grant',p_quantity,'gift') returning id into new_lot;
    insert into public.credit_movements(wallet_id,lot_id,delta,kind,operation_key,audit_id,reason_code)
      values(w.id,new_lot,p_quantity,'admin_adjust','admin:'||audit_id,audit_id,'admin_grant');
  else
    remaining:=-p_quantity;
    for lot in select id from public.credit_lots where wallet_id=w.id
      order by case consumption_class when 'gift' then 0 else 1 end,created_at,id loop
      take:=least(remaining,model_private.lot_available(lot.id));
      if take>0 then
        insert into public.credit_movements(wallet_id,lot_id,delta,kind,operation_key,audit_id,reason_code)
          values(w.id,lot.id,-take,'admin_adjust','admin:'||audit_id||':'||lot.id,audit_id,'admin_revoke');
        remaining:=remaining-take;
      end if;
      exit when remaining=0;
    end loop;
  end if;
  return jsonb_build_object('auditId',audit_id,'quantity',p_quantity::text);
end $$;

create function public.resolve_incident(p_incident uuid,p_resolution text,p_reason text,p_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); incident public.financial_incidents; prior model_private.admin_audit; audit_id uuid;
begin
  if actor is null or not exists(select 1 from model_private.admin_roles where user_id=actor and role='finance')
    then raise exception 'forbidden'; end if;
  if p_key is null or p_resolution not in ('recovered_externally','loss_accepted')
    or nullif(btrim(p_reason),'') is null then raise exception 'reason_required'; end if;
  select * into incident from public.financial_incidents where id=p_incident;
  if not found then raise exception 'not_found'; end if;
  perform 1 from public.wallets where id=incident.wallet_id for update;
  select * into incident from public.financial_incidents where id=p_incident for update;
  select * into prior from model_private.admin_audit where request_key=p_key;
  if found then
    if prior.action<>'resolve_incident' or prior.target_id<>p_incident or prior.reason<>p_reason
      or incident.resolution_code<>p_resolution then raise exception 'idempotency_conflict'; end if;
    return jsonb_build_object('incidentId',p_incident,'state',incident.state);
  end if;
  if incident.state='resolved' then raise exception 'already_resolved'; end if;
  insert into model_private.admin_audit(actor_kind,actor_user_id,actor_ref,action,target_type,target_id,reason,request_key)
    values('user',actor,actor,'resolve_incident','financial_incident',incident.id,p_reason,p_key) returning id into audit_id;
  update public.financial_incidents set state='resolved',resolution_code=p_resolution,resolution_audit_id=audit_id
    where id=incident.id;
  if not exists(select 1 from public.financial_incidents where wallet_id=incident.wallet_id and state='open')
    and not exists(select 1 from public.refunds r join public.payments p on p.id=r.payment_id
      join public.purchases b on b.id=p.purchase_id where b.wallet_id=incident.wallet_id and r.state='pending') then
    update public.wallets set state='active' where id=incident.wallet_id and state='blocked';
  end if;
  return jsonb_build_object('incidentId',incident.id,'state','resolved');
end $$;

create or replace function model_private.apply_payment_event(p_provider text,p_account text,p_event text,p_external text,
  p_purchase_ref text,p_type text,p_amount bigint,p_currency text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e public.payment_events; fp text;
begin
  if not exists(select 1 from model_private.payment_adapter_accounts where provider=p_provider
    and provider_account=p_account and enabled) then raise exception 'provider_account_forbidden'; end if;
  if nullif(btrim(p_event),'') is null or nullif(btrim(p_external),'') is null or p_type not in ('confirmed','failed','refunded')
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

revoke execute on function model_private.apply_refund_core(uuid,text,bigint,text,text,uuid,text,uuid,uuid),
  model_private.apply_refund_adapter(uuid,text,bigint,text,uuid,uuid),
  model_private.reconcile_refunds(integer) from public,anon,authenticated,foundation_worker,model_payment_adapter;
grant execute on function model_private.apply_refund_adapter(uuid,text,bigint,text,uuid,uuid) to model_payment_adapter;
grant execute on function model_private.reconcile_refunds(integer) to model_payment_adapter;
revoke execute on function public.apply_refund_admin(uuid,text,bigint,text,uuid) from public,anon,foundation_worker,model_payment_adapter;
grant execute on function public.apply_refund_admin(uuid,text,bigint,text,uuid) to authenticated;
revoke execute on function public.adjust_credits(uuid,bigint,text,uuid),public.resolve_incident(uuid,text,text,uuid)
  from public,anon,foundation_worker,model_payment_adapter;
grant execute on function public.adjust_credits(uuid,bigint,text,uuid),public.resolve_incident(uuid,text,text,uuid)
  to authenticated;
