-- Nightly maintenance cleanup for expired standalone auth tokens, rate limits, and stale playback sessions.
-- Run via cron with psql "$DATABASE_URL" -f deploy/cleanup-db.sql

begin;

delete from public.auth_rate_limits
where window_started_at < now() - interval '2 days';

delete from public.auth_email_actions
where expires_at < now() - interval '7 days';

delete from public.auth_recovery_grants
where expires_at < now() - interval '7 days';

delete from public.refresh_tokens
where expires_at < now() - interval '1 day'
   or (revoked_at is not null and revoked_at < now() - interval '7 days');

delete from public.learning_playbacks
where expires_at < now() - interval '7 days';

commit;
