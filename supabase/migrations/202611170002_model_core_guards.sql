-- Keep maintenance locks bounded to the requested batch.
create or replace function model_private.reconcile_jobs(p_after uuid default null,p_limit integer default 20) returns jsonb language plpgsql security definer set search_path='' as $$
declare row record; j public.jobs; sr public.service_revisions; targets uuid[]; last_id uuid; count_rows integer := 0;
begin
  if p_limit is null or p_limit<1 or p_limit>100 then raise exception 'invalid_input'; end if;
  select array_agg(id order by id) into targets from (
    select id from public.jobs where status in ('queued','running') and (p_after is null or id>p_after) order by id limit p_limit
  ) batch;
  if targets is null then return jsonb_build_object('cursor',null,'count',0); end if;
  for row in select distinct owner_id from public.jobs where id=any(targets) order by owner_id loop
    perform 1 from public.profiles where user_id=row.owner_id for update;
  end loop;
  for row in select distinct document_id from public.jobs where id=any(targets) order by document_id loop
    perform 1 from public.documents where id=row.document_id for update;
  end loop;
  for row in select distinct variant_id from public.jobs where id=any(targets) order by variant_id loop
    perform 1 from public.variants where id=row.variant_id for update;
  end loop;
  for row in select distinct w.id from public.wallets w join public.jobs pending on pending.owner_id=w.user_id where pending.id=any(targets) order by w.id loop
    perform 1 from public.wallets where id=row.id for update;
  end loop;
  foreach last_id in array targets loop
    j := model_private.lock_job(last_id); count_rows:=count_rows+1;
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
  return jsonb_build_object('cursor',case when count_rows=p_limit then targets[count_rows] else null end,'count',count_rows);
end $$;

create function model_private.immutable_row() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'immutable_record'; end $$;
create trigger immutable_version before update on public.versions for each row execute function model_private.immutable_row();
create trigger immutable_analysis before update on public.analyses for each row execute function model_private.immutable_row();
create trigger immutable_movement before update on public.credit_movements for each row execute function model_private.immutable_row();
create trigger immutable_service_revision before update on public.service_revisions for each row execute function model_private.immutable_row();
create function model_private.protect_published_template() returns trigger language plpgsql set search_path='' as $$
begin if old.state='published' then raise exception 'immutable_record'; end if; return new; end $$;
create trigger immutable_published_template before update on public.template_revisions for each row execute function model_private.protect_published_template();
create function model_private.protect_terminal_job() returns trigger language plpgsql set search_path='' as $$
begin if old.status in ('succeeded','failed') then raise exception 'job_terminal'; end if; return new; end $$;
create trigger immutable_terminal_job before update on public.jobs for each row execute function model_private.protect_terminal_job();
revoke execute on function model_private.immutable_row(),model_private.protect_published_template(),model_private.protect_terminal_job() from public,anon,authenticated,foundation_worker;
