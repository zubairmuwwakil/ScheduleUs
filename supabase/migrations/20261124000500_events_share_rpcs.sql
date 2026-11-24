-- Event writes and share links. All RPC-only; each function checks auth.uid() itself.

create function public.create_event(
  p_circle uuid, p_title text, p_start timestamptz, p_end timestamptz,
  p_location text default null, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if not public.is_circle_member(p_circle) then raise exception 'not_a_member'; end if;

  insert into public.events (circle_id, created_by, title, start_at, end_at, location_text, note)
  values (p_circle, v_uid, p_title, p_start, p_end, p_location, p_note)
  returning id into v_id;

  insert into public.event_responses (event_id, user_id, response) values (v_id, v_uid, 'in');
  return v_id;
end;
$$;

create function public.update_event(
  p_event uuid, p_title text, p_start timestamptz, p_end timestamptz,
  p_location text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_event public.events;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select * into v_event from public.events where id = p_event;
  if not found or not public.is_circle_member(v_event.circle_id) then
    raise exception 'not_a_member';
  end if;
  if v_event.created_by is distinct from v_uid then raise exception 'not_creator'; end if;
  if v_event.status = 'cancelled' then raise exception 'event_cancelled'; end if;

  update public.events
  set title = p_title, start_at = p_start, end_at = p_end,
      location_text = p_location, note = p_note, updated_at = now()
  where id = p_event;
end;
$$;

create function public.cancel_event(p_event uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_event public.events;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select * into v_event from public.events where id = p_event;
  if not found or not public.is_circle_member(v_event.circle_id) then
    raise exception 'not_a_member';
  end if;
  if v_event.created_by is distinct from v_uid then raise exception 'not_creator'; end if;

  update public.events set status = 'cancelled', updated_at = now() where id = p_event;
end;
$$;

create function public.respond_to_event(p_event uuid, p_response text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_event public.events;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  select * into v_event from public.events where id = p_event;
  if not found or not public.is_circle_member(v_event.circle_id) then
    raise exception 'not_a_member';
  end if;
  if v_event.status <> 'active' then raise exception 'event_cancelled'; end if;

  insert into public.event_responses (event_id, user_id, response)
  values (p_event, v_uid, p_response)
  on conflict (event_id, user_id) do update set response = excluded.response;
end;
$$;

create function public.create_share_link()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  update public.share_links set revoked_at = now() where user_id = v_uid and revoked_at is null;
  insert into public.share_links (user_id, token) values (v_uid, v_token);
  return v_token;
end;
$$;

create function public.revoke_share_link()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  update public.share_links set revoked_at = now() where user_id = v_uid and revoked_at is null;
end;
$$;

revoke execute on function
  public.create_event(uuid, text, timestamptz, timestamptz, text, text),
  public.update_event(uuid, text, timestamptz, timestamptz, text, text),
  public.cancel_event(uuid), public.respond_to_event(uuid, text),
  public.create_share_link(), public.revoke_share_link()
from public, anon;
grant execute on function
  public.create_event(uuid, text, timestamptz, timestamptz, text, text),
  public.update_event(uuid, text, timestamptz, timestamptz, text, text),
  public.cancel_event(uuid), public.respond_to_event(uuid, text),
  public.create_share_link(), public.revoke_share_link()
to authenticated;
