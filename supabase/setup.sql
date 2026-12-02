-- =====================================================================
-- Doodle World — Supabase setup (run ONCE in Supabase → SQL Editor)
--
-- One table is the whole "mailbox" between children's phones and the
-- client screens. A row lives only a few seconds: the screen saves the
-- drawing in its own browser (IndexedDB) and deletes the row at once.
--
-- Security model (anon / publishable key is public by design):
--   * phones may only INSERT (they can never read, list or delete);
--   * a screen may only SELECT / DELETE rows whose session_id equals the
--     x-dw-screen header it sends — i.e. its own 132-bit random screen id
--     (the secret inside its QR code). Screens cannot see each other's rows.
-- Safe to re-run.
-- =====================================================================

create table if not exists public.doodle_uploads (
  id              uuid primary key,
  session_id      text        not null check (session_id ~ '^[A-Za-z0-9_-]{22,64}$'),
  world_id        text        check (world_id is null or world_id ~ '^[a-z0-9-]{1,64}$'),
  character_type  text        check (character_type is null or character_type ~ '^[a-z0-9-]{1,32}$'),
  child_name      text        check (child_name is null or char_length(child_name) <= 24),
  mime            text        not null default 'image/webp' check (mime in ('image/webp', 'image/png')),
  image_b64       text        not null check (octet_length(image_b64) between 100 and 2000000),
  created_at      timestamptz not null default now()
);

create index if not exists doodle_uploads_session_created_idx
  on public.doodle_uploads (session_id, created_at);

alter table public.doodle_uploads enable row level security;

-- Only what each side needs.
revoke all on table public.doodle_uploads from anon, authenticated;
grant insert, select, delete on table public.doodle_uploads to anon;

-- Helper: the screen id sent by the client in the x-dw-screen header.
create or replace function public.dw_screen_header()
returns text
language sql
stable
as $$
  select coalesce((current_setting('request.headers', true))::json ->> 'x-dw-screen', '')
$$;

drop policy if exists "phones insert drawings"   on public.doodle_uploads;
drop policy if exists "screen reads its own"     on public.doodle_uploads;
drop policy if exists "screen deletes its own"   on public.doodle_uploads;

create policy "phones insert drawings"
  on public.doodle_uploads for insert to anon
  with check (true);                                   -- column checks above validate the data

create policy "screen reads its own"
  on public.doodle_uploads for select to anon
  using (session_id = public.dw_screen_header());

create policy "screen deletes its own"
  on public.doodle_uploads for delete to anon
  using (session_id = public.dw_screen_header());

-- Flood guard: at most 30 drawings waiting for one screen.
create or replace function public.dw_limit_pending()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select count(*) from public.doodle_uploads where session_id = new.session_id) >= 30 then
    raise exception 'too many pending uploads for this screen' using errcode = 'P0001';
  end if;
  new.created_at := now();                             -- never trust the phone's clock
  return new;
end;
$$;

drop trigger if exists dw_limit_pending on public.doodle_uploads;
create trigger dw_limit_pending
  before insert on public.doodle_uploads
  for each row execute function public.dw_limit_pending();

-- ---------------------------------------------------------------------
-- Cleanup: drawings sent to a screen that was switched off are removed
-- after 6 hours. Needs the pg_cron extension (Database → Extensions →
-- pg_cron → Enable). If pg_cron is not enabled this block is skipped.
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'doodle-world-cleanup';
    perform cron.schedule(
      'doodle-world-cleanup',
      '*/30 * * * *',
      $job$ delete from public.doodle_uploads where created_at < now() - interval '6 hours' $job$
    );
  else
    raise notice 'pg_cron not enabled — skipping the automatic cleanup job';
  end if;
end;
$$;
