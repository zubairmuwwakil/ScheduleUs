begin;
select plan(49);

-- Setup as postgres: A (creator), B (stranger), C (pending requester), D (member)
select set_config('test.a', tests.new_user('a@x.test')::text, true);
select set_config('test.b', tests.new_user('b@x.test')::text, true);
select set_config('test.c', tests.new_user('c@x.test')::text, true);
select set_config('test.d', tests.new_user('d@x.test')::text, true);
select set_config('test.circle', gen_random_uuid()::text, true);

insert into public.circles (id, name, template, created_by)
values (current_setting('test.circle')::uuid, 'Club', 'friends', current_setting('test.a')::uuid);
insert into public.circle_members (circle_id, user_id, detail_level) values
  (current_setting('test.circle')::uuid, current_setting('test.a')::uuid, 'free_busy'),
  (current_setting('test.circle')::uuid, current_setting('test.d')::uuid, 'free_busy');
insert into public.join_requests (circle_id, user_id)
values (current_setting('test.circle')::uuid, current_setting('test.c')::uuid);
insert into public.events (id, circle_id, created_by, title, start_at, end_at)
values ('00000000-0000-0000-0000-0000000000e1', current_setting('test.circle')::uuid,
        current_setting('test.a')::uuid, 'Dinner', '2026-12-01 18:00+00', '2026-12-01 20:00+00');
insert into public.event_responses (event_id, user_id, response)
values ('00000000-0000-0000-0000-0000000000e1', current_setting('test.d')::uuid, 'in');

-- Grants / privileges (as postgres)
select is(
  (select count(*)::int from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      and has_table_privilege('anon', c.oid, 'select,insert,update,delete')),
  0, 'anon has no privileges on any public table');
select is(
  (select count(*)::int from unnest(array['circles','circle_members','invites','join_requests','events','event_responses','share_links','profiles']) t
    where has_table_privilege('authenticated', 'public.' || t, 'insert')),
  0, 'authenticated cannot insert into RPC-only tables');
select ok(not has_function_privilege('anon', 'public.is_circle_member(uuid)', 'execute'), 'anon cannot execute is_circle_member');
select ok(has_function_privilege('authenticated', 'public.is_circle_member(uuid)', 'execute'), 'authenticated can execute is_circle_member');
select ok(not has_function_privilege('anon', 'public.can_view_profile(uuid)', 'execute'), 'anon cannot execute can_view_profile');
select ok(has_function_privilege('authenticated', 'public.can_view_profile(uuid)', 'execute'), 'authenticated can execute can_view_profile');
select ok(not has_function_privilege('anon', 'tests.act_as(uuid)', 'execute'), 'anon cannot execute tests.act_as');
select ok(not has_function_privilege('authenticated', 'tests.act_as(uuid)', 'execute'), 'authenticated cannot execute tests.act_as');
select ok(not has_function_privilege('anon', 'tests.new_user(text)', 'execute'), 'anon cannot execute tests.new_user');
select ok(not has_function_privilege('authenticated', 'tests.new_user(text)', 'execute'), 'authenticated cannot execute tests.new_user');
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('is_circle_member', 'can_view_profile')
      and p.prosecdef and p.provolatile = 's' and p.proconfig @> array['search_path=""']),
  2, 'helpers are security definer, stable, search_path empty');

-- A writes own data
select tests.act_as(current_setting('test.a')::uuid);
select lives_ok($$insert into public.busy_blocks (user_id, start_at, end_at, source, title)
  values (auth.uid(), '2026-12-01 10:00+00', '2026-12-01 11:00+00', 'manual', 'secret')$$, 'A inserts own busy block');
select lives_ok($$insert into public.manual_rules (user_id, weekdays, start_minute, end_minute)
  values (auth.uid(), '{1}', 540, 600)$$, 'A inserts own manual rule');
select lives_ok($$insert into public.private_overrides (user_id, external_id) values (auth.uid(), 'ext1')$$, 'A inserts own override');
select throws_ok($$insert into public.busy_blocks (user_id, start_at, end_at, source)
  values (current_setting('test.b')::uuid, '2026-12-01 10:00+00', '2026-12-01 11:00+00', 'manual')$$,
  '42501', null, 'A cannot insert a busy block for B');
select is((select count(*)::int from public.busy_blocks), 1, 'A sees own busy block');
select lives_ok($$update public.profiles set display_name = 'Alice', time_zone = 'Europe/London' where id = auth.uid()$$, 'A updates own allowed profile fields');
select throws_ok($$update public.profiles set last_sync_at = now() where id = auth.uid()$$, '42501', null, 'A cannot update last_sync_at directly');
select throws_ok($$update public.profiles set sync_enabled = true where id = auth.uid()$$, '42501', null, 'A cannot update sync_enabled directly');
select is((select count(*)::int from public.profiles where id = current_setting('test.d')::uuid), 1, 'A sees profile of a circle co-member');
select is((select count(*)::int from public.profiles where id = current_setting('test.c')::uuid), 1, 'A (member) sees pending requester profile');
select is((select count(*)::int from public.profiles where id = current_setting('test.b')::uuid), 0, 'A does not see stranger profile');
select throws_ok($$insert into public.circles (name, created_by) values ('X', auth.uid())$$, '42501', null, 'A cannot insert circles directly');
select throws_ok($$insert into public.circle_members (circle_id, user_id) values (current_setting('test.circle')::uuid, current_setting('test.b')::uuid)$$,
  '42501', null, 'A cannot insert circle_members directly');
select lives_ok($$update public.circles set name = 'Renamed' where id = current_setting('test.circle')::uuid$$, 'creator renames circle');
select throws_ok($$update public.circles set template = 'family' where id = current_setting('test.circle')::uuid$$, '42501', null, 'creator cannot change template');
select lives_ok($$update public.circle_members set muted = true where user_id = auth.uid()$$, 'member updates own muted');
select throws_ok($$update public.circle_members set joined_at = now() where user_id = auth.uid()$$, '42501', null, 'member cannot update joined_at');
select is((select count(*)::int from public.join_requests), 1, 'member sees join requests of own circle');

-- B (stranger) sees nothing
reset role;
select tests.act_as(current_setting('test.b')::uuid);
select is_empty($$select 1 from public.busy_blocks$$, 'B cannot select busy_blocks');
select is_empty($$select 1 from public.manual_rules$$, 'B cannot select manual_rules');
select is_empty($$select 1 from public.private_overrides$$, 'B cannot select private_overrides');
select is_empty($$select 1 from public.profiles where id <> auth.uid()$$, 'B sees no other profiles');
select is_empty($$select 1 from public.circles$$, 'B sees no circles');
select is_empty($$select 1 from public.circle_members$$, 'B sees no memberships');
select is_empty($$select 1 from public.events$$, 'B sees no events');
select is_empty($$select 1 from public.event_responses$$, 'B sees no event responses');
select is_empty($$select 1 from public.join_requests$$, 'B sees no join requests');
select is_empty($$update public.busy_blocks set title = 'x' returning 1$$, 'B cannot update A busy blocks');
select is_empty($$delete from public.manual_rules returning 1$$, 'B cannot delete A rules');

-- C (pending requester) sees nothing of the circle, not even members' profiles
reset role;
select tests.act_as(current_setting('test.c')::uuid);
select is((select count(*)::int from public.profiles where id <> auth.uid()), 0, 'pending requester sees no member profiles');
select is((select count(*)::int from public.circles) + (select count(*)::int from public.circle_members)
  + (select count(*)::int from public.events), 0, 'pending requester sees no circle, members or events');

-- D leaves and loses access
reset role;
select tests.act_as(current_setting('test.d')::uuid);
select is((select count(*)::int from public.event_responses), 1, 'member D sees event response');
select lives_ok($$delete from public.circle_members where user_id = auth.uid()$$, 'D leaves circle');
select is((select count(*)::int from public.events), 0, 'departed D no longer sees events');

-- Creator A leaves: loses creator powers over the circle
reset role;
select tests.act_as(current_setting('test.a')::uuid);
select lives_ok($$delete from public.circle_members where user_id = auth.uid()$$, 'creator A leaves circle');
select is_empty($$update public.circles set name = 'Defaced' returning 1$$, 'departed creator cannot rename circle');
select is_empty($$delete from public.circles returning 1$$, 'departed creator cannot delete circle');
reset role;
select is((select name from public.circles where id = current_setting('test.circle')::uuid), 'Renamed', 'circle name unchanged after departed creator attempt');

select * from finish();
rollback;
