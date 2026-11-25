begin;
select plan(91);

select set_config('test.a', tests.new_user('a@x.test')::text, true);
select set_config('test.b', tests.new_user('b@x.test')::text, true);
select set_config('test.c', tests.new_user('c@x.test')::text, true);
select set_config('test.d', tests.new_user('d@x.test')::text, true);

-- Privileges (as postgres)
select is(
  (select count(*)::int from unnest(array[
    'public.create_circle(text,text)', 'public.create_invite(uuid)', 'public.revoke_invite(uuid)',
    'public.request_join(text)', 'public.approve_join(uuid)', 'public.decline_join(uuid)',
    'public.remove_member(uuid,uuid)']) f
    where has_function_privilege('anon', f, 'execute')),
  0, 'anon cannot execute any circle RPC');
select is(
  (select count(*)::int from unnest(array[
    'public.create_circle(text,text)', 'public.create_invite(uuid)', 'public.revoke_invite(uuid)',
    'public.request_join(text)', 'public.approve_join(uuid)', 'public.decline_join(uuid)',
    'public.remove_member(uuid,uuid)']) f
    where has_function_privilege('authenticated', f, 'execute')),
  7, 'authenticated can execute every circle RPC');
select throws_ok($$select public.create_circle('X')$$, 'P0001', 'not_authenticated', 'RPC without auth.uid() raises');

-- A creates circles
select tests.act_as(current_setting('test.a')::uuid);
select set_config('test.c1', public.create_circle('Us', 'partner')::text, true);
select set_config('test.c2', public.create_circle('Friends', 'friends')::text, true);
select set_config('test.c3', public.create_circle('NoTemplate')::text, true);
select is((select detail_level from public.circle_members where circle_id = current_setting('test.c1')::uuid and user_id = auth.uid()),
  'details', 'partner creator starts at details');
select is((select detail_level from public.circle_members where circle_id = current_setting('test.c2')::uuid and user_id = auth.uid()),
  'free_busy', 'friends creator starts at free_busy');
select is((select detail_level from public.circle_members where circle_id = current_setting('test.c3')::uuid and user_id = auth.uid()),
  'free_busy', 'no-template creator starts at free_busy');
select is((select created_by from public.circles where id = current_setting('test.c1')::uuid), auth.uid(), 'circle created_by is caller');
select set_config('test.tok1', public.create_invite(current_setting('test.c1')::uuid), true);
select matches(current_setting('test.tok1'), '^[0-9a-f]{48}$', 'invite token is 48 hex chars');
select is((select expires_at > now() + interval '6 days 23 hours' from public.invites where token = current_setting('test.tok1')),
  true, 'invite expires in about 7 days');

-- event in circle 1 (as postgres)
reset role;
insert into public.events (circle_id, created_by, title, start_at, end_at)
values (current_setting('test.c1')::uuid, current_setting('test.a')::uuid, 'Dinner', '2026-12-01 18:00+00', '2026-12-01 20:00+00');

-- B requests; pending requester sees nothing of the circle
select tests.act_as(current_setting('test.b')::uuid);
select set_config('test.rb', public.request_join(current_setting('test.tok1'))::text, true);
select isnt(current_setting('test.rb'), '', 'request_join returns an id');
select is(public.request_join(current_setting('test.tok1'))::text, current_setting('test.rb'), 'repeat request returns the same pending id');
select is_empty($$select 1 from public.circles where id = current_setting('test.c1')::uuid$$, 'pending B sees no circle');
select is_empty($$select 1 from public.circle_members where circle_id = current_setting('test.c1')::uuid$$, 'pending B sees no members');
select is_empty($$select 1 from public.events where circle_id = current_setting('test.c1')::uuid$$, 'pending B sees no events');
select is_empty($$select 1 from public.invites$$, 'pending B sees no invites');
select is((select count(*)::int from public.join_requests), 1, 'pending B sees own join request');
select is_empty($$select 1 from public.profiles where id = current_setting('test.a')::uuid$$, 'pending B sees no member profile');

-- C also requests; B still sees only their own
reset role;
select tests.act_as(current_setting('test.c')::uuid);
select set_config('test.rc', public.request_join(current_setting('test.tok1'))::text, true);
reset role;
select tests.act_as(current_setting('test.b')::uuid);
select is_empty($$select 1 from public.join_requests where user_id <> auth.uid()$$, 'B sees none of the other pending request');
select is((select count(*)::int from public.join_requests), 1, 'B sees exactly one join request');
select is_empty($$select 1 from public.invites$$, 'B still sees 0 invites');

-- A approves B
reset role;
select tests.act_as(current_setting('test.a')::uuid);
select lives_ok($$select public.approve_join(current_setting('test.rb')::uuid)$$, 'member approves join request');
select throws_ok($$select public.approve_join(current_setting('test.rb')::uuid)$$, 'P0001', 'request_not_pending', 'cannot approve twice');
select throws_ok($$select public.decline_join(current_setting('test.rb')::uuid)$$, 'P0001', 'request_not_pending', 'cannot decline an approved request');
reset role;
select is((select detail_level from public.circle_members where circle_id = current_setting('test.c1')::uuid and user_id = current_setting('test.b')::uuid),
  'free_busy', 'approved joiner starts at free_busy');
select is((select status from public.join_requests where id = current_setting('test.rb')::uuid), 'approved', 'request marked approved');
select is((select decided_by from public.join_requests where id = current_setting('test.rb')::uuid), current_setting('test.a')::uuid, 'decided_by recorded');
select isnt((select decided_at from public.join_requests where id = current_setting('test.rb')::uuid), null, 'decided_at recorded');

-- B now sees the circle
select tests.act_as(current_setting('test.b')::uuid);
select is((select count(*)::int from public.circles where id = current_setting('test.c1')::uuid), 1, 'approved B sees the circle');
select is((select count(*)::int from public.circle_members where circle_id = current_setting('test.c1')::uuid), 2, 'approved B sees both members');
select is((select count(*)::int from public.events where circle_id = current_setting('test.c1')::uuid), 1, 'approved B sees events');

-- Denials enforced only by RLS policies (B is a non-creator member)
select is_empty($$update public.circles set name = 'Hacked' where id = current_setting('test.c1')::uuid returning 1$$, 'non-creator cannot rename circle');
select is_empty($$delete from public.circles where id = current_setting('test.c1')::uuid returning 1$$, 'non-creator cannot delete circle');
select is_empty($$delete from public.circle_members where circle_id = current_setting('test.c1')::uuid and user_id = current_setting('test.a')::uuid returning 1$$,
  'non-creator cannot delete another member row');
select is_empty($$update public.circle_members set muted = true where circle_id = current_setting('test.c1')::uuid and user_id = current_setting('test.a')::uuid returning 1$$,
  'cannot update another member muted');
reset role;
select is((select name from public.circles where id = current_setting('test.c1')::uuid), 'Us', 'circle name unchanged');
select is((select count(*)::int from public.circle_members where circle_id = current_setting('test.c1')::uuid), 2, 'both member rows intact');
select is((select muted from public.circle_members where circle_id = current_setting('test.c1')::uuid and user_id = current_setting('test.a')::uuid), false, 'A muted unchanged');

-- Invalid invites
update public.invites set expires_at = now() - interval '1 day' where token = current_setting('test.tok1');
select tests.act_as(current_setting('test.d')::uuid);
select throws_ok($$select public.request_join(current_setting('test.tok1'))$$, 'P0001', 'invite_invalid', 'expired invite is invalid');
select throws_ok($$select public.request_join('nosuchtoken')$$, 'P0001', 'invite_invalid', 'unknown invite is invalid');
reset role;
update public.invites set expires_at = now() + interval '7 days' where token = current_setting('test.tok1');
select tests.act_as(current_setting('test.a')::uuid);
select set_config('test.tok2', public.create_invite(current_setting('test.c1')::uuid), true);
select lives_ok($$select public.revoke_invite((select id from public.invites where token = current_setting('test.tok2')))$$, 'member revokes invite');
reset role;
select set_config('test.inv1', (select id::text from public.invites where token = current_setting('test.tok1')), true);
select tests.act_as(current_setting('test.d')::uuid);
select throws_ok($$select public.request_join(current_setting('test.tok2'))$$, 'P0001', 'invite_invalid', 'revoked invite is invalid');
select throws_ok($$select public.revoke_invite(current_setting('test.inv1')::uuid)$$, 'P0001', 'not_a_member', 'non-member cannot revoke');
select throws_ok($$select public.revoke_invite('00000000-0000-0000-0000-00000000dead')$$, 'P0001', 'not_a_member', 'revoke of unknown invite raises not_a_member');

-- Already a member
reset role;
select tests.act_as(current_setting('test.b')::uuid);
select throws_ok($$select public.request_join(current_setting('test.tok1'))$$, 'P0001', 'already_member', 'member cannot request again');

-- Declined user cannot reuse the invite
reset role;
select tests.act_as(current_setting('test.a')::uuid);
select lives_ok($$select public.decline_join(current_setting('test.rc')::uuid)$$, 'member declines request');
reset role;
select is((select status from public.join_requests where id = current_setting('test.rc')::uuid), 'declined', 'request marked declined');
select tests.act_as(current_setting('test.c')::uuid);
select throws_ok($$select public.request_join(current_setting('test.tok1'))$$, 'P0001', 'invite_invalid', 'declined user cannot reuse the same invite');
reset role;
select tests.act_as(current_setting('test.a')::uuid);
select set_config('test.tok3', public.create_invite(current_setting('test.c1')::uuid), true);
reset role;
select tests.act_as(current_setting('test.c')::uuid);
select set_config('test.rc2', public.request_join(current_setting('test.tok3'))::text, true);
select isnt(current_setting('test.rc2'), current_setting('test.rc'), 'declined user gets a new pending request with a new invite');

-- Non-member denials
reset role;
select tests.act_as(current_setting('test.d')::uuid);
select throws_ok($$select public.approve_join(current_setting('test.rc2')::uuid)$$, 'P0001', 'not_a_member', 'non-member cannot approve');
select throws_ok($$select public.decline_join(current_setting('test.rc2')::uuid)$$, 'P0001', 'not_a_member', 'non-member cannot decline');
select throws_ok($$select public.create_invite(current_setting('test.c1')::uuid)$$, 'P0001', 'not_a_member', 'non-member cannot create invite');
select throws_ok($$select public.approve_join('00000000-0000-0000-0000-00000000dead')$$, 'P0001', 'request_not_found', 'approve unknown request raises');
reset role;
select tests.act_as(current_setting('test.c')::uuid);
select throws_ok($$select public.approve_join(current_setting('test.rc2')::uuid)$$, 'P0001', 'not_a_member', 'requester cannot approve own request');

-- remove_member
reset role;
select tests.act_as(current_setting('test.b')::uuid);
select throws_ok($$select public.remove_member(current_setting('test.c1')::uuid, current_setting('test.a')::uuid)$$, 'P0001', 'not_creator', 'non-creator cannot remove members');
reset role;
select tests.act_as(current_setting('test.a')::uuid);
select throws_ok($$select public.remove_member(current_setting('test.c1')::uuid, current_setting('test.a')::uuid)$$, 'P0001', 'cannot_remove_self', 'creator cannot remove self');
select lives_ok($$select public.remove_member(current_setting('test.c1')::uuid, current_setting('test.b')::uuid)$$, 'creator removes member');
reset role;
select tests.act_as(current_setting('test.b')::uuid);
select is_empty($$select 1 from public.circles where id = current_setting('test.c1')::uuid$$, 'removed B loses the circle');
select is_empty($$select 1 from public.events where circle_id = current_setting('test.c1')::uuid$$, 'removed B loses events');
select is_empty($$select 1 from public.circle_members where circle_id = current_setting('test.c1')::uuid$$, 'removed B loses members');

-- Leaving: C approved then leaves
reset role;
select tests.act_as(current_setting('test.a')::uuid);
select lives_ok($$select public.approve_join(current_setting('test.rc2')::uuid)$$, 'A approves C');
reset role;
select tests.act_as(current_setting('test.c')::uuid);
select is((select count(*)::int from public.events where circle_id = current_setting('test.c1')::uuid), 1, 'C sees events while a member');
select lives_ok($$delete from public.circle_members where user_id = auth.uid() and circle_id = current_setting('test.c1')::uuid$$, 'C leaves');
select is_empty($$select 1 from public.events where circle_id = current_setting('test.c1')::uuid$$, 'departed C loses events');
select is_empty($$select 1 from public.circle_members where circle_id = current_setting('test.c1')::uuid$$, 'departed C loses members');
select is_empty($$select 1 from public.circles where id = current_setting('test.c1')::uuid$$, 'departed C loses the circle');

-- A removed or departed user may request again (B, via a fresh invite)
reset role;
select tests.act_as(current_setting('test.a')::uuid);
select set_config('test.tok4', public.create_invite(current_setting('test.c1')::uuid), true);
reset role;
select tests.act_as(current_setting('test.b')::uuid);
select lives_ok($$select public.request_join(current_setting('test.tok4'))$$, 'removed user can request again');

-- Circle full: A + 49 bulk users in a circle created as postgres
reset role;
select set_config('test.cf', gen_random_uuid()::text, true);
insert into public.circles (id, name, created_by) values (current_setting('test.cf')::uuid, 'Big', current_setting('test.a')::uuid);
insert into public.circle_members (circle_id, user_id) values (current_setting('test.cf')::uuid, current_setting('test.a')::uuid);
do $$
declare uid uuid;
begin
  for i in 1..49 loop
    uid := tests.new_user('bulk' || i || '@x.test');
    insert into public.circle_members (circle_id, user_id) values (current_setting('test.cf')::uuid, uid);
  end loop;
end $$;
select is((select count(*)::int from public.circle_members where circle_id = current_setting('test.cf')::uuid), 50, 'big circle has 50 members');
insert into public.invites (circle_id, token, created_by)
values (current_setting('test.cf')::uuid, 'fulltoken', current_setting('test.a')::uuid);
select tests.act_as(current_setting('test.d')::uuid);
select throws_ok($$select public.request_join('fulltoken')$$, 'P0001', 'circle_full', 'request_join on a full circle fails');
reset role;
insert into public.join_requests (circle_id, user_id) values (current_setting('test.cf')::uuid, current_setting('test.d')::uuid);
select set_config('test.rd', (select id::text from public.join_requests where circle_id = current_setting('test.cf')::uuid), true);
select tests.act_as(current_setting('test.a')::uuid);
select throws_ok($$select public.approve_join(current_setting('test.rd')::uuid)$$, 'P0001', 'circle_full', 'approve_join on a full circle fails');

-- Creator succession: A creates a circle; B then D join later (explicit joined_at)
reset role;
select tests.act_as(current_setting('test.a')::uuid);
select set_config('test.s1', public.create_circle('Succession', 'friends')::text, true);
reset role;
insert into public.circle_members (circle_id, user_id, joined_at) values
  (current_setting('test.s1')::uuid, current_setting('test.d')::uuid, now() + interval '2 hours'),
  (current_setting('test.s1')::uuid, current_setting('test.b')::uuid, now() + interval '1 hour');
insert into public.events (circle_id, created_by, title, start_at, end_at)
values (current_setting('test.s1')::uuid, current_setting('test.a')::uuid, 'Picnic', '2026-12-05 12:00+00', '2026-12-05 14:00+00');
select tests.act_as(current_setting('test.a')::uuid);
select lives_ok($$delete from public.circle_members where circle_id = current_setting('test.s1')::uuid and user_id = auth.uid()$$, 'creator leaves circle');
reset role;
select is((select created_by from public.circles where id = current_setting('test.s1')::uuid), current_setting('test.b')::uuid,
  'earliest-joined remaining member becomes creator');
select tests.act_as(current_setting('test.b')::uuid);
select isnt_empty($$update public.circles set name = 'Ours now' where id = current_setting('test.s1')::uuid returning 1$$, 'successor can rename circle');
select lives_ok($$select public.remove_member(current_setting('test.s1')::uuid, current_setting('test.d')::uuid)$$, 'successor can remove a member');
select throws_ok($$select public.remove_member(current_setting('test.s1')::uuid, auth.uid())$$, 'P0001', 'cannot_remove_self', 'successor cannot remove self');
reset role;
select is((select count(*)::int from public.circle_members where circle_id = current_setting('test.s1')::uuid), 1, 'only successor remains');
select tests.act_as(current_setting('test.b')::uuid);
select lives_ok($$delete from public.circle_members where circle_id = current_setting('test.s1')::uuid and user_id = auth.uid()$$, 'last member leaves');
reset role;
select is_empty($$select 1 from public.circles where id = current_setting('test.s1')::uuid$$, 'circle deleted when last member leaves');
select is_empty($$select 1 from public.events where circle_id = current_setting('test.s1')::uuid$$, 'its events are deleted too');

-- Creator account deletion: circle, other memberships and events survive
select set_config('test.s2', gen_random_uuid()::text, true);
insert into public.circles (id, name, created_by) values (current_setting('test.s2')::uuid, 'Survivors', current_setting('test.a')::uuid);
insert into public.circle_members (circle_id, user_id, joined_at) values
  (current_setting('test.s2')::uuid, current_setting('test.a')::uuid, now()),
  (current_setting('test.s2')::uuid, current_setting('test.c')::uuid, now() + interval '2 hours'),
  (current_setting('test.s2')::uuid, current_setting('test.d')::uuid, now() + interval '1 hour');
insert into public.events (id, circle_id, created_by, title, start_at, end_at) values
  ('00000000-0000-0000-0000-0000000000a1', current_setting('test.s2')::uuid, current_setting('test.a')::uuid, 'By A', '2026-12-06 12:00+00', '2026-12-06 13:00+00'),
  ('00000000-0000-0000-0000-0000000000d1', current_setting('test.s2')::uuid, current_setting('test.d')::uuid, 'By D', '2026-12-07 12:00+00', '2026-12-07 13:00+00');
select lives_ok($$delete from auth.users where id = current_setting('test.a')::uuid$$, 'creator account deleted');
select is((select count(*)::int from public.circles where id = current_setting('test.s2')::uuid), 1, 'circle survives creator account deletion');
select is((select created_by from public.circles where id = current_setting('test.s2')::uuid), current_setting('test.d')::uuid,
  'created_by passes to the earliest-joined remaining member');
select is((select count(*)::int from public.circle_members where circle_id = current_setting('test.s2')::uuid), 2, 'other memberships survive');
select is((select created_by from public.events where id = '00000000-0000-0000-0000-0000000000d1'), current_setting('test.d')::uuid,
  'other member''s event survives');
select ok(exists (select 1 from public.events where id = '00000000-0000-0000-0000-0000000000a1' and created_by is null),
  'deleted creator''s event stays with created_by null');
select is_empty($$select 1 from public.circles where id = current_setting('test.c2')::uuid$$, 'circle whose only member was deleted is gone');
select ok((select c.created_by is not null and exists (select 1 from public.circle_members m where m.circle_id = c.id and m.user_id = c.created_by)
    from public.circles c where c.id = current_setting('test.cf')::uuid),
  'big circle passes creator to a remaining member');
select is((select count(*)::int from public.circle_members where circle_id = current_setting('test.cf')::uuid), 49, 'big circle keeps its other 49 members');
select tests.act_as(current_setting('test.d')::uuid);
select isnt_empty($$update public.circles set name = 'Still here' where id = current_setting('test.s2')::uuid returning 1$$, 'successor D can rename');

-- Deleting a circle still cascades cleanly
select isnt_empty($$delete from public.circles where id = current_setting('test.s2')::uuid returning 1$$, 'creator deletes circle');
reset role;
select is((select count(*)::int from public.circle_members where circle_id = current_setting('test.s2')::uuid)
  + (select count(*)::int from public.events where circle_id = current_setting('test.s2')::uuid), 0,
  'circle deletion cascades members and events');
select is((select count(*)::int from public.circles where id = current_setting('test.s2')::uuid), 0, 'deleted circle stays deleted');

select * from finish();
rollback;
