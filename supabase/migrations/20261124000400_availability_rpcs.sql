-- Availability RPCs and privacy side effects.

-- Single home for the device-block privacy rules (applies to RPC and direct writes alike).
create function public.busy_blocks_apply_privacy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.source = 'device' then
    if not exists (
      select 1 from public.circle_members
      where user_id = new.user_id and detail_level = 'details'
    ) then
      new.title := null;
    end if;
    if new.external_id is not null and exists (
      select 1 from public.private_overrides
      where user_id = new.user_id and external_id = new.external_id
    ) then
      new.is_private := true;
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.busy_blocks_apply_privacy() from public, anon;

create trigger busy_blocks_apply_privacy
  before insert or update on public.busy_blocks
  for each row execute function public.busy_blocks_apply_privacy();

-- Strip stored device titles when a user no longer has any 'details' membership.
create function public.circle_members_strip_titles()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.circle_members
    where user_id = old.user_id and detail_level = 'details'
  ) then
    update public.busy_blocks set title = null
    where user_id = old.user_id and source = 'device' and title is not null;
  end if;
  return null;
end;
$$;
revoke execute on function public.circle_members_strip_titles() from public, anon;

create trigger circle_members_strip_titles
  after update of detail_level or delete on public.circle_members
  for each row execute function public.circle_members_strip_titles();

-- Track manual edits.
create function public.touch_last_edited()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  row_data jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  -- shared by busy_blocks and manual_rules; device-sourced block changes don't count
  if tg_table_name = 'busy_blocks' and row_data ->> 'source' <> 'manual' then
    return null;
  end if;
  update public.profiles set last_edited_at = now() where id = (row_data ->> 'user_id')::uuid;
  return null;
end;
$$;
revoke execute on function public.touch_last_edited() from public, anon;

create trigger busy_blocks_touch_last_edited
  after insert or update or delete on public.busy_blocks
  for each row execute function public.touch_last_edited();
create trigger manual_rules_touch_last_edited
  after insert or update or delete on public.manual_rules
  for each row execute function public.touch_last_edited();

create function public.replace_device_blocks(p_window_start timestamptz, p_window_end timestamptz, p_blocks jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if p_window_end <= p_window_start then raise exception 'invalid_window'; end if;
  if p_window_end - p_window_start > interval '60 days' then raise exception 'window_too_large'; end if;

  create temporary table pg_temp.incoming on commit drop as
    select * from jsonb_to_recordset(coalesce(p_blocks, '[]'::jsonb))
      as t(external_id text, start_at timestamptz, end_at timestamptz, title text);
  if exists (select 1 from pg_temp.incoming where external_id is null) then
    drop table pg_temp.incoming;
    raise exception 'external_id_required';
  end if;

  delete from public.busy_blocks
  where user_id = uid and source = 'device'
    and ((start_at < p_window_end and end_at > p_window_start)
      or external_id in (select external_id from pg_temp.incoming));

  -- title/is_private rules are applied by the busy_blocks_apply_privacy trigger
  insert into public.busy_blocks (user_id, start_at, end_at, title, source, external_id)
  select uid, start_at, end_at, title, 'device', external_id from pg_temp.incoming;

  drop table pg_temp.incoming;

  update public.profiles set sync_enabled = true, last_sync_at = now() where id = uid;
end;
$$;

create function public.disable_device_sync()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  delete from public.busy_blocks where user_id = uid and source = 'device';
  update public.profiles set sync_enabled = false where id = uid;
end;
$$;

create function public.set_event_private(p_external_id text, p_private boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if p_private then
    insert into public.private_overrides (user_id, external_id) values (uid, p_external_id)
    on conflict do nothing;
  else
    delete from public.private_overrides where user_id = uid and external_id = p_external_id;
  end if;
  update public.busy_blocks set is_private = p_private
  where user_id = uid and source = 'device' and external_id = p_external_id;
end;
$$;

revoke execute on function public.replace_device_blocks(timestamptz, timestamptz, jsonb) from public, anon;
revoke execute on function public.disable_device_sync() from public, anon;
revoke execute on function public.set_event_private(text, boolean) from public, anon;
grant execute on function public.replace_device_blocks(timestamptz, timestamptz, jsonb) to authenticated;
grant execute on function public.disable_device_sync() to authenticated;
grant execute on function public.set_event_private(text, boolean) to authenticated;
