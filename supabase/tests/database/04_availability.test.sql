begin;
select plan(46);

select set_config('test.a', tests.new_user('a@x.test')::text, true);
select set_config('test.c', tests.new_user('c@x.test')::text, true);
select set_config('test.x', tests.new_user('x@x.test')::text, true);

-- Privileges
select is(
  (select count(*)::int from unnest(array[
    'public.replace_device_blocks(timestamptz,timestamptz,jsonb)',
    'public.disable_device_sync()', 'public.set_event_private(text,boolean)']) f
    where has_function_privilege('anon', f, 'execute')),
  0, 'anon cannot execute availability RPCs');
select is(
  (select count(*)::int from unnest(array[
    'public.replace_device_blocks(timestamptz,timestamptz,jsonb)',
    'public.disable_device_sync()', 'public.set_event_private(text,boolean)']) f
    where has_function_privilege('authenticated', f, 'execute')),
  3, 'authenticated can execute availability RPCs');
select throws_ok($$select public.disable_device_sync()$$, 'P0001', 'not_authenticated', 'RPC without auth.uid() raises');

-- Setup: A has a details circle, C only free_busy, X is bystander with a details circle
select tests.act_as(current_setting('test.a')::uuid);
select set_config('test.ca', public.create_circle('Us', 'partner')::text, true);
reset role;
select tests.act_as(current_setting('test.c')::uuid);
select public.create_circle('Pals', 'friends');
reset role;
select tests.act_as(current_setting('test.x')::uuid);
select public.create_circle('Xs', 'partner');

-- A syncs two titled blocks
reset role;
select tests.act_as(current_setting('test.a')::uuid);
select public.replace_device_blocks('2026-12-01 00:00+00', '2026-12-08 00:00+00', $j$[
  {"external_id":"ext-1","start_at":"2026-12-02 10:00+00","end_at":"2026-12-02 11:00+00","title":"Dentist"},
  {"external_id":"ext-2","start_at":"2026-12-03 10:00+00","end_at":"2026-12-03 11:00+00","title":"Therapy"}]$j$);
select is((select count(*)::int from public.busy_blocks where source = 'device'), 2, 'A has 2 device rows');
select is((select count(*)::int from public.busy_blocks where title is not null), 2, 'titles stored for details user');
select is((select sync_enabled from public.profiles where id = auth.uid()), true, 'sync_enabled true');
select isnt((select last_sync_at from public.profiles where id = auth.uid()), null, 'last_sync_at set');

-- manual block, then re-sync with 1 block
insert into public.busy_blocks (user_id, start_at, end_at, title, source)
values (auth.uid(), '2026-12-04 10:00+00', '2026-12-04 11:00+00', 'Gym', 'manual');
select public.replace_device_blocks('2026-12-01 00:00+00', '2026-12-08 00:00+00', $j$[
  {"external_id":"ext-1","start_at":"2026-12-02 10:00+00","end_at":"2026-12-02 11:00+00","title":"Dentist"}]$j$);
select is((select count(*)::int from public.busy_blocks where source = 'device'), 1, 'resync leaves exactly 1 device row');
select is((select count(*)::int from public.busy_blocks where source = 'manual'), 1, 'manual block untouched by resync');

-- Always private survives re-sync
select public.set_event_private('ext-1', true);
select is((select is_private from public.busy_blocks where external_id = 'ext-1'), true, 'set_event_private marks existing row');
select is((select count(*)::int from public.private_overrides), 1, 'override stored');
select public.replace_device_blocks('2026-12-01 00:00+00', '2026-12-08 00:00+00', $j$[
  {"external_id":"ext-1","start_at":"2026-12-02 10:00+00","end_at":"2026-12-02 11:00+00","title":"Dentist"},
  {"external_id":"ext-3","start_at":"2026-12-05 10:00+00","end_at":"2026-12-05 11:00+00","title":"Lunch"}]$j$);
select is((select is_private from public.busy_blocks where external_id = 'ext-1'), true, 'override survives re-sync');
select is((select is_private from public.busy_blocks where external_id = 'ext-3'), false, 'other blocks not private');

-- block straddling window edge does not collide on resync
select public.replace_device_blocks('2026-12-02 10:30+00', '2026-12-09 00:00+00', $j$[
  {"external_id":"ext-1","start_at":"2026-12-02 10:00+00","end_at":"2026-12-02 11:00+00","title":"Dentist"}]$j$);
select is((select count(*)::int from public.busy_blocks where external_id = 'ext-1'), 1, 'edge-straddling block does not duplicate');

-- unmark
select public.set_event_private('ext-1', false);
select is((select is_private from public.busy_blocks where external_id = 'ext-1'), false, 'unmarking clears is_private');
select is((select count(*)::int from public.private_overrides), 0, 'override deleted');
select public.set_event_private('ext-1', true);

-- window validation
select throws_ok($$select public.replace_device_blocks('2026-12-01 00:00+00', '2027-02-05 00:00+00', '[]')$$,
  'P0001', 'window_too_large', '66-day window rejected');
select throws_ok($$select public.replace_device_blocks('2026-12-01 00:00+00', '2027-01-31 00:00+00', '[]')$$,
  'P0001', 'window_too_large', '61-day window rejected');
select throws_ok($$select public.replace_device_blocks('2026-12-02 00:00+00', '2026-12-01 00:00+00', '[]')$$,
  'P0001', 'invalid_window', 'inverted window rejected');

-- X cannot affect A's rows
reset role;
select tests.act_as(current_setting('test.x')::uuid);
select public.set_event_private('ext-1', false);
select public.disable_device_sync();
reset role;
select is((select count(*)::int from public.busy_blocks where user_id = current_setting('test.a')::uuid and source = 'device'), 1,
  'X disabling sync does not delete A rows');
select is((select is_private from public.busy_blocks where external_id = 'ext-1' and user_id = current_setting('test.a')::uuid), true,
  'X set_event_private does not touch A rows');

-- Recurring device events: occurrences share the series external_id (X)
select tests.act_as(current_setting('test.x')::uuid);
select lives_ok($$select public.replace_device_blocks('2026-12-01 00:00+00', '2026-12-08 00:00+00', $j$[
  {"external_id":"r-1","start_at":"2026-12-02 09:00+00","end_at":"2026-12-02 09:30+00","title":"Standup"},
  {"external_id":"r-1","start_at":"2026-12-03 09:00+00","end_at":"2026-12-03 09:30+00","title":"Standup"}]$j$)$$,
  'two occurrences sharing external_id sync');
select is((select count(*)::int from public.busy_blocks where external_id = 'r-1'), 2, 'both occurrences stored');
select public.set_event_private('r-1', true);
select is((select count(*)::int from public.busy_blocks where external_id = 'r-1' and is_private), 2,
  'set_event_private on the series id marks every occurrence');
select public.replace_device_blocks('2026-12-01 00:00+00', '2026-12-08 00:00+00', $j$[
  {"external_id":"r-1","start_at":"2026-12-02 09:00+00","end_at":"2026-12-02 09:30+00","title":"Standup"},
  {"external_id":"r-1","start_at":"2026-12-03 09:00+00","end_at":"2026-12-03 09:30+00","title":"Standup"},
  {"external_id":"r-1","start_at":"2026-12-04 09:00+00","end_at":"2026-12-04 09:30+00","title":"Standup"}]$j$);
select is((select count(*)::int from public.busy_blocks where external_id = 'r-1' and is_private), 3,
  'every occurrence stays private after re-sync');
select throws_ok($$select public.replace_device_blocks('2026-12-01 00:00+00', '2026-12-08 00:00+00', $j$[
  {"external_id":"r-2","start_at":"2026-12-02 09:00+00","end_at":"2026-12-02 09:30+00"},
  {"external_id":"r-2","start_at":"2026-12-02 09:00+00","end_at":"2026-12-02 10:00+00"}]$j$)$$,
  'P0001', 'duplicate_block', 'duplicate (external_id, start_at) pair rejected');
select is((select count(*)::int from public.busy_blocks where source = 'device'), 3, 'rejected payload writes nothing');
select throws_ok($$select public.replace_device_blocks(null, '2026-12-08 00:00+00', '[]')$$,
  'P0001', 'invalid_window', 'null window start rejected');
select throws_ok($$select public.replace_device_blocks('2026-12-01 00:00+00', null, '[]')$$,
  'P0001', 'invalid_window', 'null window end rejected');
-- a stored block entirely outside the window whose external_id reappears in the payload
select public.replace_device_blocks('2026-12-15 00:00+00', '2026-12-22 00:00+00', $j$[
  {"external_id":"r-out","start_at":"2026-12-20 09:00+00","end_at":"2026-12-20 10:00+00"}]$j$);
select lives_ok($$select public.replace_device_blocks('2026-12-01 00:00+00', '2026-12-08 00:00+00', $j$[
  {"external_id":"r-out","start_at":"2026-12-20 09:00+00","end_at":"2026-12-20 11:00+00"}]$j$)$$,
  'out-of-window block reappearing in payload does not collide');
select is((select end_at from public.busy_blocks where external_id = 'r-out'), '2026-12-20 11:00+00'::timestamptz,
  'out-of-window block replaced by payload version');
reset role;

-- C (free_busy only) syncs titled blocks: titles null
select tests.act_as(current_setting('test.c')::uuid);
select public.replace_device_blocks('2026-12-01 00:00+00', '2026-12-08 00:00+00', $j$[
  {"external_id":"c-1","start_at":"2026-12-02 10:00+00","end_at":"2026-12-02 11:00+00","title":"Secret"}]$j$);
select is((select title from public.busy_blocks where external_id = 'c-1'), null, 'free_busy-only user gets null title (RPC)');
-- direct insert bypassing RPC
insert into public.busy_blocks (user_id, start_at, end_at, title, source, external_id)
values (auth.uid(), '2026-12-03 10:00+00', '2026-12-03 11:00+00', 'Direct', 'device', 'c-2');
select is((select title from public.busy_blocks where external_id = 'c-2'), null, 'direct insert title nulled by trigger');
-- direct insert with existing override
insert into public.private_overrides (user_id, external_id) values (auth.uid(), 'c-3');
insert into public.busy_blocks (user_id, start_at, end_at, source, external_id)
values (auth.uid(), '2026-12-03 12:00+00', '2026-12-03 13:00+00', 'device', 'c-3');
select is((select is_private from public.busy_blocks where external_id = 'c-3'), true, 'direct insert honors override');
-- manual title kept for free_busy user
insert into public.busy_blocks (user_id, start_at, end_at, title, source)
values (auth.uid(), '2026-12-04 10:00+00', '2026-12-04 11:00+00', 'Mine', 'manual');
select is((select title from public.busy_blocks where source = 'manual'), 'Mine', 'manual title kept for free_busy user');

-- A switches only details membership to free_busy: device titles nulled, manual kept
reset role;
select tests.act_as(current_setting('test.a')::uuid);
select is((select count(*)::int from public.busy_blocks where title is not null), 2, 'A has titled rows before switch (1 device + manual)');
update public.circle_members set detail_level = 'free_busy' where user_id = auth.uid();
select is((select count(*)::int from public.busy_blocks where source = 'device' and title is not null), 0, 'switch nulls device titles');
select is((select title from public.busy_blocks where source = 'manual'), 'Gym', 'manual title survives stripping');
select public.replace_device_blocks('2026-12-01 00:00+00', '2026-12-08 00:00+00', $j$[
  {"external_id":"ext-9","start_at":"2026-12-02 10:00+00","end_at":"2026-12-02 11:00+00","title":"Later"}]$j$);
select is((select title from public.busy_blocks where external_id = 'ext-9'), null, 'later syncs store no titles');

-- A goes back to details, syncs, then leaves the circle: titles nulled
update public.circle_members set detail_level = 'details' where user_id = auth.uid();
select public.replace_device_blocks('2026-12-01 00:00+00', '2026-12-08 00:00+00', $j$[
  {"external_id":"ext-9","start_at":"2026-12-02 10:00+00","end_at":"2026-12-02 11:00+00","title":"Later"}]$j$);
select is((select title from public.busy_blocks where external_id = 'ext-9'), 'Later', 'titles stored again with details membership');
delete from public.circle_members where user_id = auth.uid();
select is((select title from public.busy_blocks where external_id = 'ext-9'), null, 'leaving last details circle nulls titles');

-- manual edits update last_edited_at
reset role;
update public.profiles set last_edited_at = null where id = current_setting('test.a')::uuid;
select tests.act_as(current_setting('test.a')::uuid);
insert into public.busy_blocks (user_id, start_at, end_at, source)
values (auth.uid(), '2026-12-06 10:00+00', '2026-12-06 11:00+00', 'manual');
select isnt((select last_edited_at from public.profiles where id = auth.uid()), null, 'manual block insert sets last_edited_at');
reset role;
update public.profiles set last_edited_at = null where id = current_setting('test.a')::uuid;
select tests.act_as(current_setting('test.a')::uuid);
insert into public.manual_rules (user_id, weekdays, start_minute, end_minute)
values (auth.uid(), '{1}', 540, 600);
select isnt((select last_edited_at from public.profiles where id = auth.uid()), null, 'manual rule insert sets last_edited_at');
reset role;
update public.profiles set last_edited_at = null where id = current_setting('test.a')::uuid;
select tests.act_as(current_setting('test.a')::uuid);
select public.replace_device_blocks('2026-12-01 00:00+00', '2026-12-08 00:00+00', '[]');
select is((select last_edited_at from public.profiles where id = auth.uid()), null, 'device sync does not touch last_edited_at');

-- disable_device_sync
select public.disable_device_sync();
select is((select count(*)::int from public.busy_blocks where source = 'device'), 0, 'disable removes device rows');
select is((select sync_enabled from public.profiles where id = auth.uid()), false, 'disable clears sync_enabled');

select * from finish();
rollback;
