-- Circle, invite and join-request RPCs. All security definer; each checks auth.uid() itself.

create function public.create_circle(p_name text, p_template text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  cid uuid;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  insert into public.circles (name, template, created_by)
  values (p_name, p_template, uid)
  returning id into cid;
  insert into public.circle_members (circle_id, user_id, detail_level)
  values (cid, uid, case when p_template = 'partner' then 'details' else 'free_busy' end);
  return cid;
end;
$$;

create function public.create_invite(p_circle uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  tok text;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.circle_members where circle_id = p_circle and user_id = uid) then
    raise exception 'not_a_member';
  end if;
  tok := encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.invites (circle_id, token, created_by) values (p_circle, tok, uid);
  return tok;
end;
$$;

create function public.revoke_invite(p_invite uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  cid uuid;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  select circle_id into cid from public.invites where id = p_invite;
  -- Unknown invite and non-member are indistinguishable to the caller.
  if cid is null or not exists (select 1 from public.circle_members where circle_id = cid and user_id = uid) then
    raise exception 'not_a_member';
  end if;
  update public.invites set revoked_at = now() where id = p_invite and revoked_at is null;
end;
$$;

create function public.request_join(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  inv public.invites;
  existing uuid;
  rid uuid;
begin
  if uid is null then raise exception 'not_authenticated'; end if;

  select * into inv from public.invites
  where token = p_token and revoked_at is null and expires_at > now();
  if not found then raise exception 'invite_invalid'; end if;

  -- Serialise with other joins/approvals on this circle so the size limit holds.
  perform 1 from public.circles where id = inv.circle_id for update;

  if exists (select 1 from public.circle_members where circle_id = inv.circle_id and user_id = uid) then
    raise exception 'already_member';
  end if;

  select id into existing from public.join_requests
  where circle_id = inv.circle_id and user_id = uid and status = 'pending';
  if found then return existing; end if;

  if exists (select 1 from public.join_requests
             where invite_id = inv.id and user_id = uid and status = 'declined') then
    raise exception 'invite_invalid';
  end if;

  if (select count(*) from public.circle_members where circle_id = inv.circle_id) >= 50 then
    raise exception 'circle_full';
  end if;

  insert into public.join_requests (circle_id, user_id, invite_id)
  values (inv.circle_id, uid, inv.id)
  returning id into rid;
  return rid;
end;
$$;

create function public.approve_join(p_request uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  req public.join_requests;
begin
  if uid is null then raise exception 'not_authenticated'; end if;

  select * into req from public.join_requests where id = p_request;
  if not found then raise exception 'request_not_found'; end if;

  perform 1 from public.circles where id = req.circle_id for update;

  if not exists (select 1 from public.circle_members where circle_id = req.circle_id and user_id = uid) then
    raise exception 'not_a_member';
  end if;

  select * into req from public.join_requests where id = p_request for update;
  if req.status <> 'pending' then raise exception 'request_not_pending'; end if;

  if (select count(*) from public.circle_members where circle_id = req.circle_id) >= 50 then
    raise exception 'circle_full';
  end if;

  insert into public.circle_members (circle_id, user_id, detail_level)
  values (req.circle_id, req.user_id, 'free_busy');
  update public.join_requests
  set status = 'approved', decided_by = uid, decided_at = now()
  where id = p_request;
end;
$$;

create function public.decline_join(p_request uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  req public.join_requests;
begin
  if uid is null then raise exception 'not_authenticated'; end if;

  select * into req from public.join_requests where id = p_request;
  if not found then raise exception 'request_not_found'; end if;

  if not exists (select 1 from public.circle_members where circle_id = req.circle_id and user_id = uid) then
    raise exception 'not_a_member';
  end if;

  select * into req from public.join_requests where id = p_request for update;
  if req.status <> 'pending' then raise exception 'request_not_pending'; end if;

  update public.join_requests
  set status = 'declined', decided_by = uid, decided_at = now()
  where id = p_request;
end;
$$;

create function public.remove_member(p_circle uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  -- Creator powers require current membership.
  if not exists (
    select 1 from public.circles c
    join public.circle_members cm on cm.circle_id = c.id and cm.user_id = uid
    where c.id = p_circle and c.created_by = uid
  ) then
    raise exception 'not_creator';
  end if;
  if p_user = uid then raise exception 'cannot_remove_self'; end if;
  delete from public.circle_members where circle_id = p_circle and user_id = p_user;
end;
$$;

revoke execute on function
  public.create_circle(text, text), public.create_invite(uuid), public.revoke_invite(uuid),
  public.request_join(text), public.approve_join(uuid), public.decline_join(uuid),
  public.remove_member(uuid, uuid)
from public, anon;
grant execute on function
  public.create_circle(text, text), public.create_invite(uuid), public.revoke_invite(uuid),
  public.request_join(text), public.approve_join(uuid), public.decline_join(uuid),
  public.remove_member(uuid, uuid)
to authenticated;
