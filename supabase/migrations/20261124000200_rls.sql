-- Row level security, grants and membership helpers.

create index circle_members_user_id on public.circle_members (user_id);
create index events_circle_id on public.events (circle_id);
create index event_responses_user_id on public.event_responses (user_id);

-- Membership helpers. security definer so policies on circle_members don't recurse.
create function public.is_circle_member(p_circle uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.circle_members cm
    where cm.circle_id = p_circle and cm.user_id = (select auth.uid())
  );
$$;

-- Own profile, a profile sharing a circle with the caller, or a pending requester
-- to a circle the caller is a member of (members need the name to approve).
create function public.can_view_profile(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user = (select auth.uid())
    or exists (
      select 1
      from public.circle_members mine
      join public.circle_members theirs on theirs.circle_id = mine.circle_id
      where mine.user_id = (select auth.uid()) and theirs.user_id = p_user
    )
    or exists (
      select 1
      from public.join_requests jr
      join public.circle_members mine on mine.circle_id = jr.circle_id
      where jr.user_id = p_user and jr.status = 'pending'
        and mine.user_id = (select auth.uid())
    );
$$;

revoke all on function public.is_circle_member(uuid) from public, anon;
revoke all on function public.can_view_profile(uuid) from public, anon;
grant execute on function public.is_circle_member(uuid) to authenticated;
grant execute on function public.can_view_profile(uuid) to authenticated;

-- Grants: Supabase grants ALL on public tables by default; start from nothing.
revoke all on all tables in schema public from anon, authenticated;

grant select on
  public.profiles, public.circles, public.circle_members, public.invites,
  public.join_requests, public.busy_blocks, public.manual_rules,
  public.private_overrides, public.events, public.event_responses, public.share_links
to authenticated;

grant insert, update, delete on public.busy_blocks, public.manual_rules, public.private_overrides to authenticated;
grant update (display_name, photo_url, time_zone, available_start_minute, available_end_minute) on public.profiles to authenticated;
grant update (name) on public.circles to authenticated;
grant delete on public.circles to authenticated;
grant update (detail_level, muted) on public.circle_members to authenticated;
grant delete on public.circle_members to authenticated;
grant delete on public.event_responses to authenticated;

-- Policies (all target authenticated; anon has no grants).
create policy profiles_select on public.profiles for select to authenticated
  using (public.can_view_profile(id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy circles_select on public.circles for select to authenticated
  using (public.is_circle_member(id));
create policy circles_update on public.circles for update to authenticated
  using (created_by = (select auth.uid()) and public.is_circle_member(id))
  with check (created_by = (select auth.uid()) and public.is_circle_member(id));
create policy circles_delete on public.circles for delete to authenticated
  using (created_by = (select auth.uid()) and public.is_circle_member(id));

create policy circle_members_select on public.circle_members for select to authenticated
  using (public.is_circle_member(circle_id));
create policy circle_members_update on public.circle_members for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy circle_members_delete on public.circle_members for delete to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.circles c where c.id = circle_id and c.created_by = (select auth.uid()))
  );

create policy invites_select on public.invites for select to authenticated
  using (public.is_circle_member(circle_id));

create policy join_requests_select on public.join_requests for select to authenticated
  using (user_id = (select auth.uid()) or public.is_circle_member(circle_id));

create policy busy_blocks_own on public.busy_blocks for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy manual_rules_own on public.manual_rules for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy private_overrides_own on public.private_overrides for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy events_select on public.events for select to authenticated
  using (public.is_circle_member(circle_id));

create policy event_responses_select on public.event_responses for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and public.is_circle_member(e.circle_id)));
create policy event_responses_delete on public.event_responses for delete to authenticated
  using (user_id = (select auth.uid()));

create policy share_links_select on public.share_links for select to authenticated
  using (user_id = (select auth.uid()));
