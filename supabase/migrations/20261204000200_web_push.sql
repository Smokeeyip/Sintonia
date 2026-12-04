begin;

create table sintonia_private.subscriptions (
  id uuid primary key default gen_random_uuid(),
  couple_id uuid not null,
  user_id uuid not null,
  endpoint text not null unique,
  public_key text not null,
  auth_key text not null,
  foreign key (couple_id, user_id) references sintonia_private.profiles on delete cascade
);

create table sintonia_private.push_jobs (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references sintonia_private.subscriptions on delete cascade,
  kind text not null check (kind in ('daily','summary','date','anniversary','question','signal')),
  dedupe text not null,
  created_at timestamptz not null default now(),
  ready_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '35 minutes'),
  attempts integer not null default 0,
  lease_token uuid,
  finished boolean not null default false,
  unique (subscription_id, kind, dedupe)
);
create index push_jobs_ready on sintonia_private.push_jobs(ready_at) where not finished;

alter table sintonia_private.subscriptions enable row level security;
alter table sintonia_private.push_jobs enable row level security;
revoke all on sintonia_private.subscriptions, sintonia_private.push_jobs from public, anon, authenticated;

create function sintonia_private.push_allowed(p sintonia_private.profiles, kind text) returns boolean
language sql immutable set search_path = '' as $$
  select case kind when 'daily' then p.push_daily when 'summary' then p.push_summary
    when 'date' then p.push_date when 'anniversary' then p.push_anniversary
    when 'question' then p.push_question when 'signal' then p.push_signals else false end;
$$;

create function public.sintonia_subscribe(p_endpoint text, p_public_key text, p_auth_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := sintonia_private.actor();
  pair sintonia_private.couples := sintonia_private.lock_pair(me);
begin
  if p_endpoint is null or octet_length(p_endpoint) > 2000 or p_endpoint !~
    '^https://(fcm[.]googleapis[.]com|([a-z0-9-]+[.])+push[.]services[.]mozilla[.]com|([a-z0-9-]+[.])+push[.]apple[.]com|([a-z0-9-]+[.])+notify[.]windows[.]com|([a-z0-9-]+[.])+wns[.]windows[.]com)/[^[:space:]#]+$'
    or p_public_key is null or p_public_key !~ '^[A-Za-z0-9_-]{87}$'
    or p_auth_key is null or p_auth_key !~ '^[A-Za-z0-9_-]{22}$' then
    raise exception 'invalid_push_device';
  end if;
  if not exists (select 1 from sintonia_private.subscriptions where endpoint = p_endpoint and user_id = me)
      and (select count(*) from sintonia_private.subscriptions where user_id = me) >= 5 then
    raise exception 'push_device_limit';
  end if;
  insert into sintonia_private.subscriptions as s (couple_id, user_id, endpoint, public_key, auth_key)
    values (pair.id, me, p_endpoint, p_public_key, p_auth_key)
  on conflict (endpoint) do update set public_key = excluded.public_key, auth_key = excluded.auth_key
  where s.user_id = me and s.couple_id = pair.id;
  if not found then raise exception 'invalid_push_device'; end if;
end;
$$;

create function public.sintonia_unsubscribe(p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  delete from sintonia_private.subscriptions
  where user_id = sintonia_private.actor() and endpoint = p_endpoint;
$$;

create function public.sintonia_device_status(p_endpoint text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from sintonia_private.subscriptions
    where user_id = sintonia_private.actor() and endpoint = p_endpoint);
$$;

create function sintonia_private.queue_signal() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into sintonia_private.push_jobs (subscription_id, kind, dedupe, expires_at)
  select s.id, 'signal', new.id::text, statement_timestamp() + interval '10 minutes'
  from sintonia_private.subscriptions s
  join sintonia_private.profiles p using (couple_id, user_id)
  where s.couple_id = new.couple_id and s.user_id = new.recipient and p.push_signals
  on conflict do nothing;
  return new;
end;
$$;

create trigger sintonia_signal_push after insert on sintonia_private.signals
  for each row execute function sintonia_private.queue_signal();

create function public.sintonia_push_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare
  local_now timestamp := statement_timestamp() at time zone 'America/Sao_Paulo';
  d date := local_now::date;
  iso_day integer := extract(isodow from d);
begin
  delete from sintonia_private.push_jobs where created_at < statement_timestamp() - interval '3 days';
  delete from sintonia_private.signals where created_at < statement_timestamp() - interval '8 days';
  delete from sintonia_private.invites where expires_at < statement_timestamp() - interval '1 day';
  delete from sintonia_private.join_limits where window_start < statement_timestamp() - interval '1 day';

  insert into sintonia_private.push_jobs (subscription_id, kind, dedupe)
  select s.id, reminder.kind, d::text
  from sintonia_private.subscriptions s
  join sintonia_private.profiles p using (couple_id, user_id)
  join sintonia_private.couples c on c.id = s.couple_id
  cross join lateral (values
    ('daily', c.daily_time, not exists (select 1 from sintonia_private.checkins f
      where f.couple_id = c.id and f.user_id = s.user_id and f.day = d)),
    ('summary', c.summary_time, c.second_user is not null),
    ('date', c.date_time, c.date_days_iso = iso_day and c.second_user is not null),
    ('question', c.question_time, c.question_days_iso = iso_day and c.second_user is not null),
    ('anniversary', c.anniversary_time, c.second_user is not null and
      extract(month from c.anniversary) = extract(month from d) and
      extract(day from c.anniversary) = extract(day from d))
  ) reminder(kind, at_time, due_on_day)
  where reminder.due_on_day and sintonia_private.push_allowed(p, reminder.kind)
    and local_now >= d + reminder.at_time
    and local_now < d + reminder.at_time + interval '15 minutes'
  on conflict (subscription_id, kind, dedupe) do nothing;
end;
$$;

create function public.sintonia_push_claim() returns table (
  id uuid, lease_token uuid, kind text, endpoint text, public_key text, auth_key text
) language sql security definer set search_path = '' as $$
  with picked as (
    select j.id
    from sintonia_private.push_jobs j
    join sintonia_private.subscriptions s on s.id = j.subscription_id
    join sintonia_private.profiles p using (couple_id, user_id)
    where not j.finished and j.attempts < 4 and j.ready_at <= statement_timestamp()
      and j.expires_at > statement_timestamp() and sintonia_private.push_allowed(p, j.kind)
      and (j.kind <> 'daily' or not exists (select 1 from sintonia_private.checkins f
        where f.couple_id = s.couple_id and f.user_id = s.user_id and f.day = sintonia_private.today()))
    order by j.ready_at, j.id limit 16 for update of j skip locked
  ), leased as (
    update sintonia_private.push_jobs j set
      lease_token = gen_random_uuid(), ready_at = statement_timestamp() + interval '2 minutes',
      attempts = j.attempts + 1
    from picked where j.id = picked.id returning j.*
  )
  select j.id, j.lease_token, j.kind, s.endpoint, s.public_key, s.auth_key
  from leased j join sintonia_private.subscriptions s on s.id = j.subscription_id;
$$;

create function public.sintonia_push_finish(p_id uuid, p_lease uuid, p_outcome text) returns void
language plpgsql security definer set search_path = '' as $$
declare device uuid;
begin
  if p_outcome = 'gone' then
    select subscription_id into device from sintonia_private.push_jobs
      where id = p_id and lease_token = p_lease for update;
    if found then delete from sintonia_private.subscriptions where id = device; end if;
  elsif p_outcome in ('delivered', 'retry', 'discarded') then
    update sintonia_private.push_jobs set
      lease_token = null,
      finished = p_outcome <> 'retry',
      ready_at = statement_timestamp() + make_interval(mins => attempts)
    where id = p_id and lease_token = p_lease;
  end if;
end;
$$;

revoke all on function sintonia_private.push_allowed(sintonia_private.profiles,text),
  sintonia_private.queue_signal() from public, anon, authenticated;
revoke all on function public.sintonia_subscribe(text,text,text), public.sintonia_unsubscribe(text),
  public.sintonia_device_status(text) from public, anon, authenticated;
grant execute on function public.sintonia_subscribe(text,text,text), public.sintonia_unsubscribe(text),
  public.sintonia_device_status(text) to authenticated;
revoke all on function public.sintonia_push_tick(), public.sintonia_push_claim(),
  public.sintonia_push_finish(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.sintonia_push_tick(), public.sintonia_push_claim(),
  public.sintonia_push_finish(uuid,uuid,text) to service_role;

commit;
