begin;
select plan(36);

select set_config('test.a', tests.new_user('a@x.test')::text, true);
select set_config('test.b', tests.new_user('b@x.test')::text, true);
select set_config('test.c', tests.new_user('c@x.test')::text, true);
select set_config('test.d', tests.new_user('d@x.test')::text, true);

select is(
  (select count(*)::int from unnest(array[
    'public.create_event(uuid,text,timestamptz,timestamptz,text,text)',
    'public.update_event(uuid,text,timestamptz,timestamptz,text,text)',
    'public.cancel_event(uuid)', 'public.respond_to_event(uuid,text)',
    'public.create_share_link()', 'public.revoke_share_link()']) f
    where has_function_privilege('anon', f, 'execute')),
  0, 'anon cannot execute any event/share RPC');
select is(
  (select count(*)::int from unnest(array[
    'public.create_event(uuid,text,timestamptz,timestamptz,text,text)',
    'public.update_event(uuid,text,timestamptz,timestamptz,text,text)',
    'public.cancel_event(uuid)', 'public.respond_to_event(uuid,text)',
    'public.create_share_link()', 'public.revoke_share_link()']) f
    where has_function_privilege('authenticated', f, 'execute')),
  6, 'authenticated can execute every event/share RPC');
select throws_ok($$select public.create_share_link()$$, 'P0001', 'not_authenticated', 'share RPC without auth raises');

-- Circle 1: A (creator) + B + C ; Circle 2: D alone
select tests.act_as(current_setting('test.a')::uuid);
select set_config('test.c1', public.create_circle('One')::text, true);
select set_config('test.t1', public.create_invite(current_setting('test.c1')::uuid), true);
reset role;
select tests.act_as(current_setting('test.b')::uuid);
select set_config('test.rb', public.request_join(current_setting('test.t1'))::text, true);
reset role;
select tests.act_as(current_setting('test.c')::uuid);
select set_config('test.rc', public.request_join(current_setting('test.t1'))::text, true);
reset role;
select tests.act_as(current_setting('test.a')::uuid);
select public.approve_join(current_setting('test.rb')::uuid);
select public.approve_join(current_setting('test.rc')::uuid);
reset role;
select tests.act_as(current_setting('test.d')::uuid);
select set_config('test.c2', public.create_circle('Two')::text, true);
reset role;

-- A creates an event
select tests.act_as(current_setting('test.a')::uuid);
select set_config('test.e1', public.create_event(current_setting('test.c1')::uuid, 'Dinner',
  '2026-12-01 18:00+00', '2026-12-01 20:00+00', 'Home', 'Bring wine')::text, true);
select isnt(current_setting('test.e1'), '', 'create_event returns an id');
select is((select response from public.event_responses where event_id = current_setting('test.e1')::uuid and user_id = auth.uid()),
  'in', 'creator auto-responds in');
select is((select created_by from public.events where id = current_setting('test.e1')::uuid), auth.uid(), 'created_by is caller');
select throws_ok($$select public.create_event(current_setting('test.c1')::uuid, 'Bad', '2026-12-01 20:00+00', '2026-12-01 18:00+00')$$,
  '23514', null, 'end before start rejected');

-- B responds, upsert
reset role;
select tests.act_as(current_setting('test.b')::uuid);
select public.respond_to_event(current_setting('test.e1')::uuid, 'out');
select is((select response from public.event_responses where event_id = current_setting('test.e1')::uuid and user_id = auth.uid()), 'out', 'B responds out');
select public.respond_to_event(current_setting('test.e1')::uuid, 'in');
select is((select count(*)::int from public.event_responses where event_id = current_setting('test.e1')::uuid and user_id = auth.uid()), 1, 'upsert keeps one row');
select is((select response from public.event_responses where event_id = current_setting('test.e1')::uuid and user_id = auth.uid()), 'in', 'B switched to in');
select throws_ok($$select public.respond_to_event(current_setting('test.e1')::uuid, 'maybe')$$, '23514', null, 'invalid response rejected');

-- Non-creator member cannot update / cancel
select throws_ok($$select public.update_event(current_setting('test.e1')::uuid, 'Hijack', '2026-12-01 18:00+00', '2026-12-01 20:00+00', null, null)$$,
  'P0001', 'not_creator', 'non-creator cannot update');
select throws_ok($$select public.cancel_event(current_setting('test.e1')::uuid)$$, 'P0001', 'not_creator', 'non-creator cannot cancel');

-- Member of a different circle (D) / total outsider
reset role;
select tests.act_as(current_setting('test.d')::uuid);
select throws_ok($$select public.create_event(current_setting('test.c1')::uuid, 'X', '2026-12-02 18:00+00', '2026-12-02 19:00+00')$$,
  'P0001', 'not_a_member', 'other-circle member cannot create here');
select throws_ok($$select public.respond_to_event(current_setting('test.e1')::uuid, 'in')$$,
  'P0001', 'not_a_member', 'other-circle member cannot respond');
select throws_ok($$select public.update_event(current_setting('test.e1')::uuid, 'X', '2026-12-01 18:00+00', '2026-12-01 20:00+00', null, null)$$,
  'P0001', 'not_a_member', 'other-circle member cannot update');
select throws_ok($$select public.cancel_event(current_setting('test.e1')::uuid)$$, 'P0001', 'not_a_member', 'other-circle member cannot cancel');
select throws_ok($$select public.respond_to_event('00000000-0000-0000-0000-000000000000', 'in')$$,
  'P0001', 'not_a_member', 'unknown event does not leak existence');
select is_empty($$select 1 from public.event_responses where event_id = current_setting('test.e1')::uuid$$, 'outsider sees no responses');

-- Creator updates
reset role;
update public.events set updated_at = '2000-01-01' where id = current_setting('test.e1')::uuid;
select tests.act_as(current_setting('test.a')::uuid);
select public.update_event(current_setting('test.e1')::uuid, 'Late dinner', '2026-12-01 19:00+00', '2026-12-01 21:00+00', 'Park', null);
select is((select title from public.events where id = current_setting('test.e1')::uuid), 'Late dinner', 'creator updates title');
select is((select updated_at > '2000-01-01'::timestamptz from public.events where id = current_setting('test.e1')::uuid), true, 'updated_at bumped');

-- Removed member can't respond or create
reset role;
select tests.act_as(current_setting('test.a')::uuid);
select public.remove_member(current_setting('test.c1')::uuid, current_setting('test.c')::uuid);
reset role;
select tests.act_as(current_setting('test.c')::uuid);
select throws_ok($$select public.respond_to_event(current_setting('test.e1')::uuid, 'in')$$, 'P0001', 'not_a_member', 'removed member cannot respond');
select throws_ok($$select public.create_event(current_setting('test.c1')::uuid, 'X', '2026-12-02 18:00+00', '2026-12-02 19:00+00')$$,
  'P0001', 'not_a_member', 'removed member cannot create');

-- Cancel; respond/update after cancel fail
reset role;
select tests.act_as(current_setting('test.a')::uuid);
select public.cancel_event(current_setting('test.e1')::uuid);
select is((select status from public.events where id = current_setting('test.e1')::uuid), 'cancelled', 'creator cancels');
reset role;
select tests.act_as(current_setting('test.b')::uuid);
select throws_ok($$select public.respond_to_event(current_setting('test.e1')::uuid, 'out')$$, 'P0001', 'event_cancelled', 'cannot respond to cancelled event');
reset role;
select tests.act_as(current_setting('test.a')::uuid);
select throws_ok($$select public.update_event(current_setting('test.e1')::uuid, 'Z', '2026-12-01 18:00+00', '2026-12-01 20:00+00', null, null)$$,
  'P0001', 'event_cancelled', 'cannot update cancelled event');

-- Creator leaving can't update/cancel: B creates event, then is removed
reset role;
select tests.act_as(current_setting('test.b')::uuid);
select set_config('test.e2', public.create_event(current_setting('test.c1')::uuid, 'B event', '2026-12-05 18:00+00', '2026-12-05 19:00+00')::text, true);
reset role;
select tests.act_as(current_setting('test.a')::uuid);
select public.remove_member(current_setting('test.c1')::uuid, current_setting('test.b')::uuid);
reset role;
select tests.act_as(current_setting('test.b')::uuid);
select throws_ok($$select public.update_event(current_setting('test.e2')::uuid, 'Z', '2026-12-05 18:00+00', '2026-12-05 19:00+00', null, null)$$,
  'P0001', 'not_a_member', 'creator after leaving cannot update');
select throws_ok($$select public.cancel_event(current_setting('test.e2')::uuid)$$, 'P0001', 'not_a_member', 'creator after leaving cannot cancel');

-- Share links
reset role;
select tests.act_as(current_setting('test.a')::uuid);
select set_config('test.s1', public.create_share_link(), true);
select set_config('test.s2', public.create_share_link(), true);
select matches(current_setting('test.s2'), '^[0-9a-f]{48}$', 'share token is 48 hex chars');
select isnt(current_setting('test.s1'), current_setting('test.s2'), 'tokens differ');
select is((select count(*)::int from public.share_links where revoked_at is null), 1, 'only one active link');
select is((select token from public.share_links where revoked_at is null), current_setting('test.s2'), 'second token is the active one');
select isnt((select revoked_at from public.share_links where token = current_setting('test.s1')), null, 'first token revoked');
select public.revoke_share_link();
select is((select count(*)::int from public.share_links where revoked_at is null), 0, 'revoke leaves no active link');
select lives_ok($$select public.revoke_share_link()$$, 'revoke with none active is a no-op');
select public.create_share_link();
reset role;
select tests.act_as(current_setting('test.d')::uuid);
select is((select count(*)::int from public.share_links), 0, 'another user sees 0 share links');

select * from finish();
rollback;
