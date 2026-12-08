-- Add optional rich link embed fields to community_posts
alter table public.community_posts
  add column if not exists link_url text,
  add column if not exists link_title text;
