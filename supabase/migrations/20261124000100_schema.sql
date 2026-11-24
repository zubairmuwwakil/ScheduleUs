create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text not null default '',
  photo_url text,
  time_zone text not null default 'UTC',
  available_start_minute int not null default 480 check (available_start_minute between 0 and 1439),
  available_end_minute int not null default 1380 check (available_end_minute between 0 and 1439),
  sync_enabled boolean not null default false,
  last_sync_at timestamptz,
  last_edited_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.circles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  template text check (template in ('partner', 'family', 'friends')),
  created_by uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now()
);

create table public.circle_members (
  circle_id uuid not null references public.circles on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  detail_level text not null default 'free_busy' check (detail_level in ('details', 'free_busy')),
  muted boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (circle_id, user_id)
);

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.circles on delete cascade,
  token text not null unique,
  created_by uuid not null references public.profiles on delete cascade,
  expires_at timestamptz not null default now() + interval '7 days',
  revoked_at timestamptz
);

create table public.join_requests (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.circles on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  invite_id uuid references public.invites on delete set null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  decided_by uuid references public.profiles on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index join_requests_one_pending
  on public.join_requests (circle_id, user_id) where status = 'pending';

create table public.busy_blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  start_at timestamptz not null,
  end_at timestamptz not null check (end_at > start_at),
  title text,
  source text not null check (source in ('device', 'manual')),
  external_id text,
  is_private boolean not null default false
);
create index busy_blocks_user_start on public.busy_blocks (user_id, start_at);
create unique index busy_blocks_device_external
  on public.busy_blocks (user_id, external_id) where source = 'device';

create table public.private_overrides (
  user_id uuid not null references public.profiles on delete cascade,
  external_id text not null,
  primary key (user_id, external_id)
);

create table public.manual_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  weekdays smallint[] not null check (cardinality(weekdays) > 0 and weekdays <@ '{0,1,2,3,4,5,6}'),
  start_minute int not null check (start_minute between 0 and 1439),
  end_minute int not null check (end_minute between 0 and 1439),
  label text,
  is_private boolean not null default false,
  valid_from date,
  valid_until date
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.circles on delete cascade,
  created_by uuid references public.profiles on delete set null,
  title text not null check (char_length(title) between 1 and 120),
  start_at timestamptz not null,
  end_at timestamptz not null check (end_at > start_at),
  location_text text,
  note text,
  status text not null default 'active' check (status in ('active', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.event_responses (
  event_id uuid not null references public.events on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  response text not null check (response in ('in', 'out')),
  primary key (event_id, user_id)
);

create table public.share_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  token text not null unique,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create unique index share_links_one_active
  on public.share_links (user_id) where revoked_at is null;

-- RLS on every table; policies are added in a later migration.
alter table public.profiles enable row level security;
alter table public.circles enable row level security;
alter table public.circle_members enable row level security;
alter table public.invites enable row level security;
alter table public.join_requests enable row level security;
alter table public.busy_blocks enable row level security;
alter table public.private_overrides enable row level security;
alter table public.manual_rules enable row level security;
alter table public.events enable row level security;
alter table public.event_responses enable row level security;
alter table public.share_links enable row level security;

-- Create a profile for every new auth user.
create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
