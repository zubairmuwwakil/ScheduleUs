-- Hardening from the whole-branch review:
--   1. creator succession / account deletion no longer destroys shared circles
--   2. recurring device events (occurrences share the series external_id)
--   3. default privileges closed to anon; trigger functions not callable
--   5. explicit membership on the creator member-removal policy

-- ---------------------------------------------------------------------------
-- 1. Creator succession
-- ---------------------------------------------------------------------------

alter table public.circles alter column created_by drop not null;
alter table public.circles drop constraint circles_created_by_fkey;
alter table public.circles
  add constraint circles_created_by_fkey
  foreign key (created_by) references public.profiles on delete set null;

-- After a member row goes away: if that member was the creator (or the circle has
-- no creator), pass creator powers to the earliest-joined remaining member; if no
-- members remain, delete the circle. Safe when the circle itself is being deleted
-- (row already gone -> nothing to do) and during account deletion, whichever of
-- the profiles FK actions (member cascade / created_by set null) runs first.
create function public.circle_members_succession()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  creator uuid;
  successor uuid;
begin
  -- Lock the circle so concurrent leavers serialise; a deleted circle is not found.
  select c.created_by into creator
  from public.circles c
  where c.id = old.circle_id
  for update;
  if not found then
    return null;
  end if;

  if creator is not null and creator <> old.user_id then
    return null;
  end if;

  select cm.user_id into successor
  from public.circle_members cm
  where cm.circle_id = old.circle_id
  order by cm.joined_at, cm.user_id
  limit 1;

  if successor is null then
    delete from public.circles where id = old.circle_id;
  else
    update public.circles set created_by = successor where id = old.circle_id;
  end if;
  return null;
end;
$$;
revoke execute on function public.circle_members_succession() from public, anon, authenticated;

create trigger circle_members_succession
  after delete on public.circle_members
  for each row execute function public.circle_members_succession();

-- ---------------------------------------------------------------------------
-- 2. Recurring device events: external_id is the series / calendar item id
-- ---------------------------------------------------------------------------

drop index public.busy_blocks_device_external;
create unique index busy_blocks_device_external
  on public.busy_blocks (user_id, external_id, start_at) where source = 'device';

-- Same signature and behaviour, plus: NULL window bounds raise 'invalid_window' and
-- duplicate (external_id, start_at) pairs raise 'duplicate_block' before any write.
create or replace function public.replace_device_blocks(p_window_start timestamptz, p_window_end timestamptz, p_blocks jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  blocks jsonb := coalesce(p_blocks, '[]'::jsonb);
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if p_window_start is null or p_window_end is null or p_window_end <= p_window_start then
    raise exception 'invalid_window';
  end if;
  if p_window_end - p_window_start > interval '60 days' then raise exception 'window_too_large'; end if;

  if exists (
    select 1 from jsonb_to_recordset(blocks) as t(external_id text)
    where t.external_id is null
  ) then
    raise exception 'external_id_required';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(blocks) as t(external_id text, start_at timestamptz)
    group by t.external_id, t.start_at
    having count(*) > 1
  ) then
    raise exception 'duplicate_block';
  end if;

  delete from public.busy_blocks b
  where b.user_id = uid and b.source = 'device'
    and ((b.start_at < p_window_end and b.end_at > p_window_start)
      or b.external_id in (
        select t.external_id from jsonb_to_recordset(blocks) as t(external_id text)));

  -- title/is_private rules are applied by the busy_blocks_apply_privacy trigger
  insert into public.busy_blocks (user_id, start_at, end_at, title, source, external_id)
  select uid, t.start_at, t.end_at, t.title, 'device', t.external_id
  from jsonb_to_recordset(blocks) as t(external_id text, start_at timestamptz, end_at timestamptz, title text);

  update public.profiles set sync_enabled = true, last_sync_at = now() where id = uid;
end;
$$;
-- create or replace keeps the existing ACL; restate it anyway.
revoke execute on function public.replace_device_blocks(timestamptz, timestamptz, jsonb) from public, anon;
grant execute on function public.replace_device_blocks(timestamptz, timestamptz, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Default privileges and trigger-function execute
-- ---------------------------------------------------------------------------

alter default privileges for role postgres in schema public revoke execute on functions from public, anon;
-- PUBLIC's EXECUTE on new functions is a global (not per-schema) default, so the
-- per-schema revoke above cannot remove it; anon inherits it through PUBLIC.
alter default privileges for role postgres revoke execute on functions from public;
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.busy_blocks_apply_privacy() from public, anon, authenticated;
revoke execute on function public.circle_members_strip_titles() from public, anon, authenticated;
revoke execute on function public.touch_last_edited() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Creator member-removal requires current membership (explicitly)
-- ---------------------------------------------------------------------------

drop policy circle_members_delete on public.circle_members;
create policy circle_members_delete on public.circle_members for delete to authenticated
  using (
    user_id = (select auth.uid())
    or (
      exists (select 1 from public.circles c where c.id = circle_id and c.created_by = (select auth.uid()))
      and public.is_circle_member(circle_id)
    )
  );
