begin;
select plan(26);

select has_table('public', t, t || ' exists')
from unnest(array[
  'profiles','circles','circle_members','invites','join_requests',
  'busy_blocks','private_overrides','manual_rules','events',
  'event_responses','share_links'
]) as t;

select col_not_null('public', 'circle_members', 'detail_level', 'detail_level is not null');
select col_default_is('public', 'circle_members', 'detail_level', 'free_busy', 'detail_level defaults to free_busy');
select col_not_null('public', 'profiles', 'available_start_minute', 'available_start_minute is not null');
select col_default_is('public', 'profiles', 'available_start_minute', '480', 'available_start_minute defaults to 480');

select lives_ok($$select tests.new_user('a@x.test')$$, 'tests.new_user creates a user');
select is(
  (select count(*)::int from public.profiles p join auth.users u on u.id = p.id where u.email = 'a@x.test'),
  1,
  'signup trigger created a matching profile'
);

select throws_ok(
  $$insert into public.busy_blocks (user_id, start_at, end_at, source)
    select id, '2026-12-01 10:00+00', '2026-12-01 10:00+00', 'manual' from public.profiles limit 1$$,
  '23514',
  null,
  'busy_blocks rejects end_at <= start_at'
);

select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  0,
  'RLS is enabled on every public table'
);

-- helper grants stay locked down
select is(
  (select count(*)::int from information_schema.routine_privileges
    where routine_schema = 'tests' and grantee in ('anon','authenticated')),
  0,
  'tests helpers are not granted to anon/authenticated'
);

-- act_as sets role and jwt sub; act_as(null) resets
select set_config('test.uid', (select id::text from public.profiles limit 1), true);
select lives_ok(
  $$select tests.act_as(current_setting('test.uid')::uuid)$$,
  'tests.act_as runs as postgres'
);
select is(current_user::text, 'authenticated', 'act_as switches to authenticated');
select is(
  (select auth.uid()),
  current_setting('test.uid')::uuid,
  'auth.uid() reflects act_as user'
);
reset role;
select lives_ok($$select tests.act_as(null)$$, 'act_as(null) resets');
select is(current_user::text, 'postgres', 'act_as(null) returns to postgres');
select is((select auth.uid()), null, 'auth.uid() is null after reset');

select * from finish();
rollback;
