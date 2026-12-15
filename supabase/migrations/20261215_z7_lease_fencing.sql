-- Fencing tokens for Z7 scheduled collectors. A stale worker cannot finish or
-- release a newer run's lease after its own lease expires.
alter table public.z7_jobs add column if not exists lease_token uuid;

-- Legacy RPCs remain for already-running workers, but can only claim/finish an
-- unfenced legacy lease. Once a v2 run owns a token, legacy finish is a no-op.
create or replace function public.z7_claim_job(p_name text, p_ttl_seconds integer)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare claimed boolean;
begin
  if p_ttl_seconds < 5 or p_ttl_seconds > 3600 then raise exception 'invalid lease ttl'; end if;
  update public.z7_jobs
     set lease_until = now() + make_interval(secs => p_ttl_seconds),
         lease_token = null,
         last_started_at = now(), run_count = run_count + 1
   where name = p_name and lease_until <= now()
  returning true into claimed;
  return coalesce(claimed, false);
end;
$$;

create or replace function public.z7_finish_job(p_name text, p_duration_ms integer, p_error text default null, p_metadata jsonb default '{}'::jsonb)
returns void
language sql security definer set search_path = ''
as $$
  update public.z7_jobs
     set lease_until = 'epoch', last_duration_ms = p_duration_ms, last_error = p_error,
         last_success_at = case when p_error is null then now() else last_success_at end,
         metadata = coalesce(p_metadata, '{}'::jsonb)
   where name = p_name and lease_token is null;
$$;

create or replace function public.z7_claim_job_v2(p_name text, p_ttl_seconds integer, p_owner uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare claimed boolean;
begin
  if p_ttl_seconds < 5 or p_ttl_seconds > 3600 or p_owner is null then
    raise exception 'invalid lease arguments';
  end if;
  update public.z7_jobs
     set lease_until = now() + make_interval(secs => p_ttl_seconds),
         lease_token = p_owner,
         last_started_at = now(), run_count = run_count + 1
   where name = p_name and lease_until <= now()
  returning true into claimed;
  return coalesce(claimed, false);
end;
$$;

create or replace function public.z7_finish_job_v2(p_name text, p_duration_ms integer, p_error text, p_metadata jsonb, p_owner uuid)
returns void
language sql security definer set search_path = ''
as $$
  update public.z7_jobs
     set lease_until = 'epoch', lease_token = null,
         last_duration_ms = p_duration_ms, last_error = p_error,
         last_success_at = case when p_error is null then now() else last_success_at end,
         metadata = coalesce(p_metadata, '{}'::jsonb)
   where name = p_name and lease_token = p_owner;
$$;

revoke all on function public.z7_claim_job_v2(text,integer,uuid) from public, anon, authenticated;
revoke all on function public.z7_finish_job_v2(text,integer,text,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.z7_claim_job_v2(text,integer,uuid) to service_role;
grant execute on function public.z7_finish_job_v2(text,integer,text,jsonb,uuid) to service_role;

insert into public.z7_flags (code,severity,area,title,finding,impact,recommended_action,status,source_url,evidence_url) values
('Z7-012','medium','Scheduler','Expired worker leases needed per-run fencing','During deployment testing, an earlier worker could outlive its lease while waiting on bounded upstream retries. A subsequent claim without an owner token could allow the stale worker to clear the newer lease.','A stale finish could permit overlapping collectors or overwrite newer run metadata.','Require a unique UUID owner on claim/finish; legacy finish only affects unfenced legacy rows. Verify with a database assertion test.','mitigated','https://supabase.com/docs/guides/cron','https://github.com/itchywonton558-del/Zencoryx1/blob/arena/7c04567a-zencoryx1/supabase/migrations/20261215_z7_lease_fencing.sql')
on conflict (code) do update set status='mitigated',last_checked_at=now();
