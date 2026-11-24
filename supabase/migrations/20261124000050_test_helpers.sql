-- Test-only helpers. Locked down: callable by postgres/service role only.
create schema if not exists tests;
revoke all on schema tests from public, anon, authenticated;

create or replace function tests.new_user(email text)
returns uuid
language plpgsql
as $$
declare
  uid uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', email, '{}'::jsonb, '{}'::jsonb, now(), now());
  return uid;
end;
$$;

-- act_as(uid): become `authenticated` with that uid for this transaction.
-- act_as(null): reset to postgres (must be called as postgres).
create or replace function tests.act_as(uid uuid)
returns void
language plpgsql
as $$
begin
  if uid is null then
    perform set_config('role', 'postgres', true);
    perform set_config('request.jwt.claims', '', true);
  else
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  end if;
end;
$$;

revoke all on function tests.new_user(text) from public, anon, authenticated;
revoke all on function tests.act_as(uuid) from public, anon, authenticated;
