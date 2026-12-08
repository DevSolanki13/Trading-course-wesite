-- Community feed & pinned announcements replacing legacy announcements
create table if not exists public.community_posts (
  id uuid primary key default gen_random_uuid(),
  post_type text not null default 'message' check (post_type in ('message', 'announcement')),
  title text,
  content text not null,
  image_url text,
  pinned boolean not null default false,
  author_id uuid,
  author_name text not null default 'Admin',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists community_posts_pinned_created_idx
  on public.community_posts (pinned desc, created_at desc);

create table if not exists public.community_replies (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts(id) on delete cascade,
  user_id uuid not null,
  author_name text not null,
  author_role text not null default 'student' check (author_role in ('admin', 'support', 'student')),
  content text not null,
  created_at timestamptz not null default now()
);

create index if not exists community_replies_post_created_idx
  on public.community_replies (post_id, created_at asc);

create table if not exists public.community_images (
  id uuid primary key,
  content text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.community_reads (
  user_id uuid primary key,
  last_read_at timestamptz not null default now()
);

alter table public.community_posts enable row level security;
alter table public.community_replies enable row level security;
alter table public.community_images enable row level security;
alter table public.community_reads enable row level security;

revoke all on public.community_posts from public, anon, authenticated;
revoke all on public.community_replies from public, anon, authenticated;
revoke all on public.community_images from public, anon, authenticated;
revoke all on public.community_reads from public, anon, authenticated;

grant select, insert, update, delete on public.community_posts to service_role;
grant select, insert, update, delete on public.community_replies to service_role;
grant select, insert, update, delete on public.community_images to service_role;
grant select, insert, update, delete on public.community_reads to service_role;
