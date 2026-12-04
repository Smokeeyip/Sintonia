begin;

create schema sintonia_private;
revoke all on schema sintonia_private from public, anon, authenticated;

create table sintonia_private.couples (
  id uuid primary key default gen_random_uuid(),
  first_user uuid not null unique references auth.users(id) on delete cascade,
  second_user uuid unique references auth.users(id) on delete cascade,
  daily_time time not null default '19:00',
  summary_time time not null default '21:00',
  date_days_iso smallint not null default 6 check (date_days_iso between 1 and 7),
  date_time time not null default '16:00',
  question_days_iso smallint not null default 1 check (question_days_iso between 1 and 7),
  question_time time not null default '19:00',
  anniversary date,
  anniversary_time time not null default '09:00',
  check (first_user <> second_user)
);

create table sintonia_private.profiles (
  couple_id uuid not null references sintonia_private.couples on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 32),
  push_daily boolean not null default false,
  push_summary boolean not null default false,
  push_date boolean not null default false,
  push_anniversary boolean not null default false,
  push_question boolean not null default false,
  push_signals boolean not null default true,
  primary key (couple_id, user_id)
);

create table sintonia_private.invites (
  couple_id uuid primary key references sintonia_private.couples on delete cascade,
  digest bytea not null unique,
  expires_at timestamptz not null
);

create table sintonia_private.join_limits (
  user_id uuid primary key references auth.users(id) on delete cascade,
  window_start timestamptz not null,
  attempts integer not null
);

create table sintonia_private.checkins (
  couple_id uuid not null,
  user_id uuid not null,
  day date not null,
  mood smallint check (mood between 1 and 5),
  energy smallint not null check (energy between 0 and 10),
  social smallint not null check (social between 0 and 10),
  light text check (light in ('open', 'maybe', 'space')),
  needs text[] not null default '{}',
  share_state boolean not null default false,
  note text not null default '' check (char_length(note) <= 240),
  share_note boolean not null default false,
  paused boolean not null default false,
  primary key (couple_id, user_id, day),
  foreign key (couple_id, user_id) references sintonia_private.profiles on delete cascade,
  check (
    cardinality(needs) <= 10 and array_position(needs, null) is null and
    needs <@ array['carinho','colo','conversa','silencio','companhia',
                   'sair','casa','massagem','romance','intimidade']::text[]
  ),
  check (not paused or cardinality(needs) = 0)
);

create table sintonia_private.wall (
  id uuid primary key,
  couple_id uuid not null,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('gratitude', 'capsule')),
  body text not null check (char_length(body) between 1 and 600),
  opens_on date,
  foreign key (couple_id, user_id) references sintonia_private.profiles on delete cascade,
  check ((kind = 'capsule') = (opens_on is not null))
);
create index wall_couple_created on sintonia_private.wall (couple_id, created_at desc, id desc);

create table sintonia_private.signals (
  id uuid primary key,
  couple_id uuid not null,
  user_id uuid not null,
  recipient uuid not null,
  kind text not null check (kind in ('hug','call','thinking','talk','come')),
  created_at timestamptz not null default now(),
  foreign key (couple_id, user_id) references sintonia_private.profiles on delete cascade,
  foreign key (couple_id, recipient) references sintonia_private.profiles on delete cascade,
  check (recipient <> user_id)
);
create index signals_couple_created on sintonia_private.signals (couple_id, created_at desc);

-- Realtime carries a revision marker for the recipient. No check-in is replicated.
create table public.sintonia_events (
  recipient uuid primary key references auth.users(id) on delete cascade,
  revision uuid not null default gen_random_uuid()
);
alter table public.sintonia_events enable row level security;
revoke all on public.sintonia_events from public, anon, authenticated;
grant select on public.sintonia_events to authenticated;
create policy sintonia_own_event on public.sintonia_events
  for select to authenticated using (recipient = (select auth.uid()));

do $$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.sintonia_events;
  end if;
end;
$$;

alter table sintonia_private.couples enable row level security;
alter table sintonia_private.profiles enable row level security;
alter table sintonia_private.invites enable row level security;
alter table sintonia_private.join_limits enable row level security;
alter table sintonia_private.checkins enable row level security;
alter table sintonia_private.wall enable row level security;
alter table sintonia_private.signals enable row level security;
revoke all on all tables in schema sintonia_private from public, anon, authenticated;

create function sintonia_private.today() returns date
language sql stable set search_path = '' as $$
  select (statement_timestamp() at time zone 'America/Sao_Paulo')::date;
$$;

create function sintonia_private.actor() returns uuid
language plpgsql stable set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is null then raise exception 'signin_required'; end if;
  return actor;
end;
$$;

create function sintonia_private.lock_pair(actor uuid) returns sintonia_private.couples
language plpgsql set search_path = '' as $$
declare pair sintonia_private.couples;
begin
  select * into pair from sintonia_private.couples c
  where c.first_user = actor or c.second_user = actor for update;
  if pair.id is null then raise exception 'pair_required'; end if;
  return pair;
end;
$$;

create function sintonia_private.partner(pair sintonia_private.couples, actor uuid) returns uuid
language sql immutable set search_path = '' as $$
  select case when pair.first_user = actor then pair.second_user
              when pair.second_user = actor then pair.first_user end;
$$;

create function sintonia_private.notify(recipient uuid) returns void
language sql set search_path = '' as $$
  insert into public.sintonia_events values (recipient, gen_random_uuid())
  on conflict on constraint sintonia_events_pkey do update set revision = excluded.revision;
$$;

create function sintonia_private.new_invite(pair_id uuid) returns text
language plpgsql set search_path = '' as $$
declare code text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
begin
  insert into sintonia_private.invites values
    (pair_id, sha256(convert_to(code, 'UTF8')), statement_timestamp() + interval '24 hours')
  on conflict (couple_id) do update set digest = excluded.digest, expires_at = excluded.expires_at;
  return regexp_replace(code, '(.{4})(.{4})(.{4})(.{4})', '\1-\2-\3-\4');
end;
$$;

create function public.sintonia_create_pair(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := sintonia_private.actor();
  pair_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(me::text, 7305));
  if exists (select 1 from sintonia_private.couples where me in (first_user, second_user)) then
    raise exception 'already_paired';
  end if;
  insert into sintonia_private.couples(first_user) values (me) returning id into pair_id;
  insert into sintonia_private.profiles(couple_id, user_id, nickname)
    values (pair_id, me, btrim(p_name));
  delete from sintonia_private.join_limits where user_id = me;
  perform sintonia_private.notify(me);
  return jsonb_build_object('code', sintonia_private.new_invite(pair_id));
end;
$$;

create function public.sintonia_rotate_invite() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := sintonia_private.actor();
  pair sintonia_private.couples := sintonia_private.lock_pair(me);
begin
  if pair.first_user <> me or pair.second_user is not null then raise exception 'invite_closed'; end if;
  return jsonb_build_object('code', sintonia_private.new_invite(pair.id));
end;
$$;

create function public.sintonia_join_pair(p_name text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := sintonia_private.actor();
  code text := upper(replace(btrim(p_code), '-', ''));
  hashed bytea;
  pair sintonia_private.couples;
  attempt integer;
begin
  if code is null or code !~ '^[0-9A-F]{16}$' then return '{"ok":false}'::jsonb; end if;
  perform pg_advisory_xact_lock(hashtextextended(me::text, 7305));
  if exists (select 1 from sintonia_private.couples where me in (first_user, second_user)) then
    raise exception 'already_paired';
  end if;
  insert into sintonia_private.join_limits as l values (me, statement_timestamp(), 1)
  on conflict (user_id) do update set
    attempts = case when l.window_start + interval '15 minutes' <= statement_timestamp()
      then 1 else least(l.attempts + 1, 11) end,
    window_start = case when l.window_start + interval '15 minutes' <= statement_timestamp()
      then statement_timestamp() else l.window_start end
  returning attempts into attempt;
  if attempt > 10 then return '{"ok":false,"wait":true}'::jsonb; end if;

  hashed := sha256(convert_to(code, 'UTF8'));
  select c.* into pair from sintonia_private.couples c
    join sintonia_private.invites i on i.couple_id = c.id
    where i.digest = hashed and i.expires_at > statement_timestamp() and c.second_user is null
    for update of c;
  -- Recheck the invite after locking the pair in case it was just rotated.
  if pair.id is null or not exists (
    select 1 from sintonia_private.invites i
    where i.couple_id = pair.id and i.digest = hashed and i.expires_at > statement_timestamp()
  ) then
    return '{"ok":false}'::jsonb;
  end if;

  update sintonia_private.couples set second_user = me where id = pair.id;
  insert into sintonia_private.profiles(couple_id, user_id, nickname)
    values (pair.id, me, btrim(p_name));
  delete from sintonia_private.invites where couple_id = pair.id;
  delete from sintonia_private.join_limits where user_id = me;
  perform sintonia_private.notify(pair.first_user);
  perform sintonia_private.notify(me);
  return '{"ok":true}'::jsonb;
end;
$$;

create function sintonia_private.duo_today(pair sintonia_private.couples, actor uuid, d date) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'partner', (
      select jsonb_build_object(
        'mood', case when other.share_state then other.mood end,
        'energy', case when other.share_state then other.energy end,
        'social', case when other.share_state then other.social end,
        'light', case when other.share_state then other.light end,
        'note', case when other.share_note then nullif(other.note, '') end
      )
      from sintonia_private.checkins other
      where other.couple_id = pair.id and other.user_id = sintonia_private.partner(pair, actor)
        and other.day = d and (other.share_state or (other.share_note and other.note <> ''))
    ),
    'matches', coalesce((
      select to_jsonb(array(
        select n from unnest(mine.needs) n
        where n = any(other.needs) order by n
      ))
      from sintonia_private.checkins mine join sintonia_private.checkins other
        on other.couple_id = mine.couple_id and other.day = mine.day
      where mine.couple_id = pair.id and mine.user_id = actor and mine.day = d
        and other.user_id = sintonia_private.partner(pair, actor)
        and not mine.paused and not other.paused
    ), '[]'::jsonb)
  );
$$;

create function public.sintonia_save_checkin(
  p_day date, p_mood smallint, p_energy smallint, p_social smallint, p_light text,
  p_needs text[], p_share_state boolean, p_note text, p_share_note boolean, p_pause boolean
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := sintonia_private.actor();
  pair sintonia_private.couples := sintonia_private.lock_pair(me);
  other uuid := sintonia_private.partner(pair, me);
  current_day date := sintonia_private.today();
  previous sintonia_private.checkins;
  visible_before jsonb;
  proposed text[] := coalesce(p_needs, '{}');
begin
  if p_day is distinct from current_day then raise exception 'day_changed'; end if;
  if cardinality(proposed) > 10 or (p_note is not null and char_length(p_note) > 240) then
    raise exception 'invalid_checkin';
  end if;
  if coalesce(p_pause, false) then
    proposed := '{}';
  end if;
  select * into previous from sintonia_private.checkins
    where couple_id = pair.id and user_id = me and day = current_day;
  if found and not (proposed <@ previous.needs) then
    raise exception 'needs_already_saved';
  end if;
  if other is not null then visible_before := sintonia_private.duo_today(pair, other, current_day); end if;

  insert into sintonia_private.checkins
    (couple_id, user_id, day, mood, energy, social, light, needs, share_state, note, share_note, paused)
  values (
    pair.id, me, current_day, p_mood, p_energy, p_social, p_light,
    array(select distinct n from unnest(proposed) n order by n), coalesce(p_share_state, false),
    coalesce(btrim(p_note), ''), coalesce(p_share_note, false), coalesce(p_pause, false)
  )
  on conflict (couple_id, user_id, day) do update set
    mood = excluded.mood, energy = excluded.energy, social = excluded.social, light = excluded.light,
    needs = excluded.needs, share_state = excluded.share_state, note = excluded.note,
    share_note = excluded.share_note, paused = excluded.paused;

  perform sintonia_private.notify(me);
  if other is not null and visible_before is distinct from sintonia_private.duo_today(pair, other, current_day) then
    perform sintonia_private.notify(other);
  end if;
end;
$$;

create function public.sintonia_snapshot() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := sintonia_private.actor();
  pair sintonia_private.couples;
  other uuid;
  d date := sintonia_private.today();
begin
  select * into pair from sintonia_private.couples where me in (first_user, second_user);
  if pair.id is null then return jsonb_build_object('day', d, 'pair', null); end if;
  other := sintonia_private.partner(pair, me);

  return jsonb_build_object(
    'day', d,
    'pair', jsonb_build_object(
      'id', pair.id,
      'has_partner', other is not null,
      'partner_name', (select nickname from sintonia_private.profiles
        where couple_id = pair.id and user_id = other),
      'schedule', jsonb_build_object(
        'daily_time', pair.daily_time, 'summary_time', pair.summary_time,
        'date_days_iso', pair.date_days_iso, 'date_time', pair.date_time,
        'question_days_iso', pair.question_days_iso, 'question_time', pair.question_time,
        'anniversary', pair.anniversary, 'anniversary_time', pair.anniversary_time
      )
    ),
    'profile', (select jsonb_build_object(
      'nickname', p.nickname, 'daily', p.push_daily, 'summary', p.push_summary,
      'date', p.push_date, 'anniversary', p.push_anniversary, 'question', p.push_question,
      'signal', p.push_signals
    ) from sintonia_private.profiles p where p.couple_id = pair.id and p.user_id = me),
    'own', (select jsonb_build_object(
      'mood', c.mood, 'energy', c.energy, 'social', c.social, 'light', c.light,
      'needs', c.needs, 'share_state', c.share_state, 'note', c.note,
      'share_note', c.share_note, 'paused', c.paused
    ) from sintonia_private.checkins c where c.couple_id = pair.id and c.user_id = me and c.day = d),
    'duo', sintonia_private.duo_today(pair, me, d),
    'week', (select jsonb_agg(jsonb_build_object(
      'day', d - relative.n,
      'own', case when a.day is not null then jsonb_build_object('mood', a.mood, 'energy', a.energy) end,
      'partner', case when b.day is not null then jsonb_build_object('mood', b.mood, 'energy', b.energy) end
    ) order by relative.n desc)
    from generate_series(0, 6) relative(n)
    left join sintonia_private.checkins a on a.couple_id = pair.id and a.user_id = me and a.day = d - relative.n
    left join sintonia_private.checkins b on b.couple_id = pair.id and b.user_id = other
      and b.day = d - relative.n and b.share_state),
    'pattern', (
      select jsonb_build_object('weekday', extract(isodow from day)::integer,
        'average', round(avg(energy), 1), 'count', count(*))
      from sintonia_private.checkins
      where couple_id = pair.id and user_id = me and day between d - 55 and d
      group by extract(isodow from day)
      having count(*) >= 3 and avg(energy) <= 4
      order by avg(energy), extract(isodow from day) limit 1
    ),
    'signals', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind,
        'mine', s.user_id = me, 'created_at', s.created_at) order by s.created_at desc, s.id desc)
      from (select s.* from sintonia_private.signals s
        where s.couple_id = pair.id and me in (s.user_id, s.recipient)
          and s.created_at >= statement_timestamp() - interval '7 days'
        order by s.created_at desc, s.id desc limit 20) s
    ), '[]'::jsonb)
  );
end;
$$;

create function public.sintonia_wall(p_before timestamptz default null, p_before_id uuid default null)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', w.id, 'kind', w.kind, 'created_at', w.created_at, 'opens_on', w.opens_on,
    'mine', w.user_id = caller.me, 'author', p.nickname, 'locked', w.opens_on > sintonia_private.today(),
    'body', case when w.opens_on is null or w.opens_on <= sintonia_private.today() then w.body end
  ) order by w.created_at desc, w.id desc), '[]'::jsonb)
  from (select sintonia_private.actor() me) caller
  join sintonia_private.couples c on caller.me in (c.first_user, c.second_user)
  cross join lateral (
    select * from sintonia_private.wall
    where couple_id = c.id and (p_before is null or (created_at, id) < (p_before, p_before_id))
    order by created_at desc, id desc limit 20
  ) w
  join sintonia_private.profiles p on (p.couple_id, p.user_id) = (w.couple_id, w.user_id);
$$;

create function public.sintonia_post_wall(p_id uuid, p_kind text, p_body text, p_opens_on date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := sintonia_private.actor();
  pair sintonia_private.couples := sintonia_private.lock_pair(me);
  other uuid := sintonia_private.partner(pair, me);
begin
  if p_kind = 'capsule' and (p_opens_on is null or p_opens_on <= sintonia_private.today()) then
    raise exception 'capsule_future';
  end if;
  if exists (select 1 from sintonia_private.wall where id = p_id and couple_id = pair.id and user_id = me) then
    return;
  end if;
  insert into sintonia_private.wall(id, couple_id, user_id, kind, body, opens_on)
    values (p_id, pair.id, me, p_kind, btrim(p_body), p_opens_on);
  perform sintonia_private.notify(me);
  if other is not null then perform sintonia_private.notify(other); end if;
end;
$$;

create function public.sintonia_delete_wall(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := sintonia_private.actor();
  pair sintonia_private.couples := sintonia_private.lock_pair(me);
  other uuid := sintonia_private.partner(pair, me);
begin
  delete from sintonia_private.wall where id = p_id and couple_id = pair.id and user_id = me;
  if found then
    perform sintonia_private.notify(me);
    if other is not null then perform sintonia_private.notify(other); end if;
  end if;
end;
$$;

create function public.sintonia_send_signal(p_id uuid, p_kind text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := sintonia_private.actor();
  pair sintonia_private.couples := sintonia_private.lock_pair(me);
  other uuid := sintonia_private.partner(pair, me);
begin
  if other is null then raise exception 'partner_required'; end if;
  if exists (select 1 from sintonia_private.signals where id = p_id and couple_id = pair.id and user_id = me) then
    return;
  end if;
  if (select count(*) from sintonia_private.signals where couple_id = pair.id and user_id = me
      and created_at > statement_timestamp() - interval '10 minutes') >= 6 then
    raise exception 'signals_cooldown';
  end if;
  insert into sintonia_private.signals(id, couple_id, user_id, recipient, kind)
    values (p_id, pair.id, me, other, p_kind);
  perform sintonia_private.notify(other);
  perform sintonia_private.notify(me);
end;
$$;

create function public.sintonia_update_profile(
  p_name text, p_daily boolean, p_summary boolean, p_date boolean,
  p_anniversary boolean, p_question boolean, p_signal boolean
) returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := sintonia_private.actor();
  pair sintonia_private.couples := sintonia_private.lock_pair(me);
  other uuid := sintonia_private.partner(pair, me);
  previous_name text;
begin
  select nickname into previous_name from sintonia_private.profiles where couple_id = pair.id and user_id = me;
  update sintonia_private.profiles set
    nickname = btrim(p_name), push_daily = p_daily, push_summary = p_summary, push_date = p_date,
    push_anniversary = p_anniversary, push_question = p_question, push_signals = p_signal
  where couple_id = pair.id and user_id = me;
  perform sintonia_private.notify(me);
  if other is not null and previous_name is distinct from btrim(p_name) then
    perform sintonia_private.notify(other);
  end if;
end;
$$;

create function public.sintonia_update_schedule(
  p_daily_time time, p_summary_time time, p_date_days_iso smallint, p_date_time time,
  p_question_days_iso smallint, p_question_time time, p_anniversary date, p_anniversary_time time
) returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := sintonia_private.actor();
  pair sintonia_private.couples := sintonia_private.lock_pair(me);
  other uuid := sintonia_private.partner(pair, me);
begin
  if '24:00'::time in (p_daily_time, p_summary_time, p_date_time, p_question_time, p_anniversary_time)
    or p_anniversary > sintonia_private.today() then raise exception 'invalid_schedule'; end if;
  update sintonia_private.couples set daily_time = p_daily_time, summary_time = p_summary_time,
    date_days_iso = p_date_days_iso, date_time = p_date_time, question_days_iso = p_question_days_iso,
    question_time = p_question_time, anniversary = p_anniversary, anniversary_time = p_anniversary_time
  where id = pair.id;
  perform sintonia_private.notify(me);
  if other is not null then perform sintonia_private.notify(other); end if;
end;
$$;

create function public.sintonia_delete_pair(p_confirm text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  me uuid := sintonia_private.actor();
  pair sintonia_private.couples := sintonia_private.lock_pair(me);
  other uuid := sintonia_private.partner(pair, me);
begin
  if p_confirm is distinct from 'APAGAR' then raise exception 'confirm_delete'; end if;
  delete from sintonia_private.couples where id = pair.id;
  delete from sintonia_private.join_limits where user_id in (me, other);
  perform sintonia_private.notify(me);
  if other is not null then perform sintonia_private.notify(other); end if;
end;
$$;

-- Revoke default public EXECUTE in this migration before granting entry points.
revoke all on all functions in schema sintonia_private from public, anon, authenticated;
do $$
declare signature regprocedure;
begin
  for signature in
    select p.oid::regprocedure from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'sintonia\_%' escape '\'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', signature);
    execute format('grant execute on function %s to authenticated', signature);
  end loop;
end;
$$;

commit;
