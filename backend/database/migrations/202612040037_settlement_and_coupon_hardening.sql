-- Harden settlement/refund outbox null handling, coupon domain errors,
-- concurrent order creation serialization, and gateway claim release.

create or replace function public.purchase_settle(p_event jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare
  o public.orders;
  pid text := p_event->>'providerPaymentId';
  nextstate text := p_event->>'status';
  eventkey text;
  owner uuid;
begin
  select * into o from public.orders where provider_order_id = p_event->>'providerOrderId' for update;
  if not found
    or o.purchase_provider is distinct from p_event->>'provider'
    or p_event->>'currency' is distinct from 'INR'
    or (p_event->>'amount')::integer is distinct from o.total_paise
    or pid is null
    or length(pid) not between 1 and 180
    or nextstate is null
    or nextstate not in ('paid', 'failed', 'cancelled', 'refunded')
  then
    raise exception 'Payment mismatch' using errcode = '22023';
  end if;

  eventkey := pid || ':' || nextstate;
  if exists(select 1 from public.purchase_events where provider = o.purchase_provider and event_key = eventkey) then
    return;
  end if;

  insert into public.payment_attempts(order_id, provider_payment_id, status, amount_paise, provider)
  values (o.id, pid, nextstate, o.total_paise, o.purchase_provider)
  on conflict (provider_payment_id) do update
    set status = case
      when public.payment_attempts.status in ('paid', 'refunded') and excluded.status in ('failed', 'cancelled')
        then public.payment_attempts.status
      else excluded.status
    end
  where public.payment_attempts.order_id = excluded.order_id
    and public.payment_attempts.amount_paise = excluded.amount_paise
  returning order_id into owner;

  if not found or owner <> o.id then
    raise exception 'Payment identity reused' using errcode = '22023';
  end if;

  if nextstate = 'paid' and o.status = 'pending' then
    update public.orders set status = 'paid', paid_at = now() where id = o.id;
    insert into public.purchase_access(user_id, course_id, order_id, active)
    values (o.user_id, o.course_id, o.id, true)
    on conflict (user_id, course_id) do update
      set order_id = excluded.order_id, active = true, purchased_at = now();
    insert into public.enrollments(user_id, course_id, order_id, source, active)
    values (o.user_id, o.course_id, o.id, 'purchase', true)
    on conflict (order_id) do nothing;
    insert into public.notification_outbox(user_id, dedupe_key, subject, body)
    values (
      o.user_id,
      'purchase:' || o.id,
      'Your course receipt',
      'Payment confirmed for ' || coalesce(nullif(o.course_snapshot->>'title', ''), 'Course')
      || '. Total INR ' || to_char(o.total_paise::numeric / 100, 'FM99999999.00')
      || '. Order ' || o.id
      || E'\nCourse: ' || coalesce(o.billing_snapshot->>'app_origin', '') || '/learn/' || coalesce(nullif(o.course_snapshot->>'slug', ''), o.course_id::text)
      || E'\nReceipt: ' || coalesce(o.billing_snapshot->>'app_origin', '') || '/dashboard/orders/' || o.id || '/receipt'
    )
    on conflict (dedupe_key) do nothing;
  elsif nextstate in ('failed', 'cancelled') and o.purchase_provider = 'mock' and o.status = 'pending' then
    update public.orders set status = nextstate where id = o.id;
  elsif nextstate = 'refunded' and o.status = 'paid' then
    update public.orders set status = 'refunded' where id = o.id;
    update public.enrollments set active = false, revoked_at = now() where order_id = o.id;
    update public.purchase_access set active = false where order_id = o.id;
  end if;

  insert into public.purchase_events(provider, event_key, order_id)
  values (o.purchase_provider, eventkey, o.id);
end;
$$;

create or replace function public.admin_mutate(p_actor uuid, p_session uuid, p_action text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare
  r text;
  target uuid;
  course_id uuid;
  current_version integer;
  result jsonb := '{}';
  rec record;
  c public.courses;
  request public.refund_requests;
  evidence jsonb;
  setting public.site_settings;
  newstate text;
  review_note_text text;
begin
  r := public.admin_guard(p_actor, p_session, p_action not in ('grant', 'refund_decide'));
  if p_action in ('course_save', 'course_state', 'module_save', 'lesson_save', 'reorder') then
    course_id := nullif(p_data->>'courseId', '')::uuid;
    if course_id is not null then
      select * into c from public.courses where id = course_id for update;
      if not found then raise exception 'Course missing' using errcode = '22023'; end if;
      if c.version <> (p_data->>'version')::integer then raise exception 'Version conflict' using errcode = '40001'; end if;
    end if;
  end if;

  case p_action
  when 'course_save' then
    if course_id is null then
      insert into public.courses(slug, title, description, price_paise, sale_price_paise, level, language, thumbnail_url, outcomes, audience, prerequisites, artwork, access_period, access_unit)
      values (p_data->>'slug', p_data->>'title', p_data->>'description', (p_data->>'price_paise')::integer, nullif(p_data->>'sale_price_paise', '')::integer, p_data->>'level', p_data->>'language', nullif(p_data->>'thumbnail_url', ''), p_data->'outcomes', p_data->>'audience', p_data->>'prerequisites', p_data->>'artwork', coalesce((p_data->>'access_period')::integer, 1), coalesce(p_data->>'access_unit', 'months'))
      returning id into course_id;
    else
      update public.courses
      set title = p_data->>'title',
          slug = p_data->>'slug',
          description = p_data->>'description',
          price_paise = (p_data->>'price_paise')::integer,
          sale_price_paise = nullif(p_data->>'sale_price_paise', '')::integer,
          level = p_data->>'level',
          language = p_data->>'language',
          thumbnail_url = nullif(p_data->>'thumbnail_url', ''),
          outcomes = p_data->'outcomes',
          audience = p_data->>'audience',
          prerequisites = p_data->>'prerequisites',
          artwork = p_data->>'artwork',
          access_period = coalesce((p_data->>'access_period')::integer, c.access_period),
          access_unit = coalesce(p_data->>'access_unit', c.access_unit),
          version = version + 1,
          updated_at = now()
      where id = course_id;
    end if;
    target := course_id;
  when 'course_state' then
    if p_data->>'status' = 'published' and not exists(select 1 from public.lessons l join public.modules m on m.id = l.module_id where m.course_id = course_id and l.published) then
      raise exception 'Publish lessons first' using errcode = '22023';
    end if;
    update public.courses set status = p_data->>'status', version = version + 1, updated_at = now() where id = course_id;
    target := course_id;
  when 'module_save' then
    target := nullif(p_data->>'id', '')::uuid;
    if target is null then
      insert into public.modules(course_id, title, position)
      select course_id, p_data->>'title', coalesce(max(m.position) + 1, 0) from public.modules m where m.course_id = course_id
      returning id into target;
    else
      update public.modules m set title = p_data->>'title' where m.id = target and m.course_id = course_id;
      if not found then raise exception 'Module mismatch' using errcode = '22023'; end if;
    end if;
    update public.courses set version = version + 1, updated_at = now() where id = course_id;
  when 'lesson_save' then
    perform 1 from public.modules m where m.id = (p_data->>'moduleId')::uuid and m.course_id = course_id;
    if not found then raise exception 'Module mismatch' using errcode = '22023'; end if;
    target := nullif(p_data->>'id', '')::uuid;
    if target is null then
      insert into public.lessons(module_id, title, position, duration_seconds, is_preview, published)
      select (p_data->>'moduleId')::uuid, p_data->>'title', coalesce(max(l.position) + 1, 0), (p_data->>'duration_seconds')::integer, (p_data->>'is_preview')::boolean, (p_data->>'published')::boolean
      from public.lessons l where l.module_id = (p_data->>'moduleId')::uuid
      returning id into target;
    else
      perform 1 from public.lessons l where l.id = target and l.module_id = (p_data->>'moduleId')::uuid;
      if not found then raise exception 'Lesson mismatch' using errcode = '22023'; end if;
      if exists(select 1 from public.lesson_progress where lesson_id = target) and exists(select 1 from public.lesson_assets a join public.lessons l on l.id = a.lesson_id where a.lesson_id = target and (a.provider_video_id is distinct from p_data->>'videoId' or l.duration_seconds <> (p_data->>'duration_seconds')::integer or l.is_preview is distinct from (p_data->>'is_preview')::boolean)) then
        raise exception 'Consumed video version is immutable; add a new lesson instead' using errcode = '22023';
      end if;
      update public.lessons set title = p_data->>'title', duration_seconds = (p_data->>'duration_seconds')::integer, is_preview = (p_data->>'is_preview')::boolean, published = (p_data->>'published')::boolean where id = target;
    end if;
    insert into public.lesson_assets(lesson_id, provider_video_id, notes, provider_status, verified_at, verified_duration)
    values (target, coalesce(p_data->>'videoId', ''), p_data->>'notes', p_data->>'provider_status', case when p_data->>'provider_status' = 'ready' then now() else null end, nullif(p_data->>'verified_duration', '')::integer)
    on conflict (lesson_id) do update
      set provider_video_id = excluded.provider_video_id,
          notes = excluded.notes,
          provider_status = excluded.provider_status,
          verified_at = excluded.verified_at,
          verified_duration = excluded.verified_duration;
    delete from public.lesson_resources where lesson_id = target;
    for rec in select value, ordinality from jsonb_array_elements(coalesce(p_data->'resources', '[]')) with ordinality loop
      insert into public.lesson_resources(lesson_id, title, content, position) values (target, rec.value->>'title', rec.value->>'content', rec.ordinality - 1);
    end loop;
    update public.courses set version = version + 1, updated_at = now() where id = course_id;
  when 'reorder' then
    if p_data->>'kind' = 'modules' then
      if (select count(*) from public.modules m where m.course_id = course_id) <> jsonb_array_length(p_data->'ids') or exists(select 1 from jsonb_array_elements_text(p_data->'ids') v where not exists(select 1 from public.modules m where m.id = v::uuid and m.course_id = course_id)) then
        raise exception 'Incomplete order' using errcode = '22023';
      end if;
      update public.modules m set position = m.position + 100000 where m.course_id = course_id;
      for rec in select value, ordinality from jsonb_array_elements_text(p_data->'ids') with ordinality loop
        update public.modules set position = rec.ordinality - 1 where id = rec.value::uuid;
      end loop;
    else
      perform 1 from public.modules m where m.id = (p_data->>'moduleId')::uuid and m.course_id = course_id;
      if not found then raise exception 'Module mismatch' using errcode = '22023'; end if;
      if (select count(*) from public.lessons where module_id = (p_data->>'moduleId')::uuid) <> jsonb_array_length(p_data->'ids') or exists(select 1 from jsonb_array_elements_text(p_data->'ids') v where not exists(select 1 from public.lessons l where l.id = v::uuid and l.module_id = (p_data->>'moduleId')::uuid)) then
        raise exception 'Incomplete order' using errcode = '22023';
      end if;
      update public.lessons set position = position + 100000 where module_id = (p_data->>'moduleId')::uuid;
      for rec in select value, ordinality from jsonb_array_elements_text(p_data->'ids') with ordinality loop
        update public.lessons set position = rec.ordinality - 1 where id = rec.value::uuid;
      end loop;
    end if;
    target := course_id;
    update public.courses set version = version + 1, updated_at = now() where id = course_id;
  when 'grant' then
    target := (p_data->>'userId')::uuid;
    course_id := (p_data->>'courseId')::uuid;
    perform 1 from public.profiles where id = target for update;
    if not found then raise exception 'User missing' using errcode = '22023'; end if;
    perform 1 from public.courses where id = course_id and status = 'published';
    if not found then raise exception 'Publish course first' using errcode = '22023'; end if;
    if not exists(select 1 from public.enrollments e where e.user_id = target and e.course_id = course_id and e.source = 'manual' and e.active and e.revoked_at is null and e.expires_at > now()) then
      insert into public.enrollments(user_id, course_id, source) values (target, course_id, 'manual');
    end if;
  when 'revoke' then
    target := (p_data->>'enrollmentId')::uuid;
    update public.enrollments set active = false, revoked_at = now() where id = target and active and revoked_at is null;
    if not found then raise exception 'Enrollment missing' using errcode = '22023'; end if;
  when 'block', 'logout_student' then
    target := (p_data->>'userId')::uuid;
    perform 1 from public.profiles where id = target and role = 'student' for update;
    if not found then raise exception 'Only student accounts can be changed here' using errcode = '22023'; end if;
    if p_action = 'block' then update public.profiles set blocked = (p_data->>'blocked')::boolean where id = target; end if;
    if p_action = 'logout_student' or coalesce((p_data->>'blocked')::boolean, false) then
      perform public.auth_revoke_devices(target, p_session, null, true);
    end if;
  when 'settings' then
    select * into setting from public.site_settings where id = true for update;
    if setting.version <> (p_data->>'version')::integer then raise exception 'Version conflict' using errcode = '40001'; end if;
    update public.site_settings
    set gst_enabled = (p_data->>'gst_enabled')::boolean,
        gst_rate_bps = (p_data->>'gst_rate_bps')::integer,
        gstin = nullif(p_data->>'gstin', ''),
        device_limit = (p_data->>'device_limit')::integer,
        refund_window_days = (p_data->>'refund_window_days')::integer,
        refund_watch_limit_percent = (p_data->>'refund_watch_limit_percent')::integer,
        public_telegram_url = nullif(p_data->>'public_telegram_url', ''),
        public_instagram_url = nullif(p_data->>'public_instagram_url', ''),
        private_telegram_url = nullif(p_data->>'private_telegram_url', ''),
        private_invite_expires_at = nullif(p_data->>'private_invite_expires_at', '')::timestamptz,
        business_name = p_data->>'business_name',
        business_address = p_data->>'business_address',
        support_email = nullif(p_data->>'support_email', ''),
        diwali_theme_enabled = coalesce((p_data->>'diwali_theme_enabled')::boolean, true),
        diwali_theme_starts_at = nullif(p_data->>'diwali_theme_starts_at', '')::timestamptz,
        diwali_theme_ends_at = nullif(p_data->>'diwali_theme_ends_at', '')::timestamptz,
        payment_provider = coalesce(nullif(p_data->>'payment_provider', ''), payment_provider),
        version = version + 1,
        updated_at = now()
    where id = true;
    update public.device_sessions set revoked_at = now()
    where id in (
      select d.id from (
        select d.id, row_number() over (partition by d.user_id order by d.last_active_at desc, d.id) as position
        from public.device_sessions d
        join public.profiles p on p.id = d.user_id
        join auth.sessions a on a.id = d.auth_session_id
        where d.admitted_at is not null and d.revoked_at is null and d.expires_at > now()
          and a.created_at > p.sessions_invalid_before and (a.not_after is null or a.not_after > now())
      ) d where d.position > (p_data->>'device_limit')::integer
    );
    result := jsonb_build_object('saved', true);
  when 'content' then
    update public.site_content set document = p_data->'document', version = version + 1, updated_at = now()
    where id = true and version = (p_data->>'version')::integer;
    if not found then raise exception 'Version conflict' using errcode = '40001'; end if;
  when 'coupon' then
    target := nullif(p_data->>'id', '')::uuid;
    if target is null then
      insert into public.coupons(code, kind, value, course_id, expires_at, total_limit, per_user_limit, active)
      values (p_data->>'code', p_data->>'kind', (p_data->>'value')::integer, nullif(p_data->>'courseId', '')::uuid, nullif(p_data->>'expiresAt', '')::timestamptz, nullif(p_data->>'totalLimit', '')::integer, (p_data->>'perUserLimit')::integer, (p_data->>'active')::boolean)
      returning id into target;
    else
      update public.coupons
      set code = p_data->>'code',
          kind = p_data->>'kind',
          value = (p_data->>'value')::integer,
          course_id = nullif(p_data->>'courseId', '')::uuid,
          expires_at = nullif(p_data->>'expiresAt', '')::timestamptz,
          total_limit = nullif(p_data->>'totalLimit', '')::integer,
          per_user_limit = (p_data->>'perUserLimit')::integer,
          active = (p_data->>'active')::boolean,
          version = version + 1
      where id = target and version = (p_data->>'version')::integer;
      if not found then raise exception 'Version conflict' using errcode = '40001'; end if;
    end if;
  when 'refund_decide' then
    target := (p_data->>'id')::uuid;
    select * into request from public.refund_requests where id = target for update;
    if not found or request.state not in ('requested', 'failed') or request.version <> (p_data->>'version')::integer then
      raise exception 'Refund already reviewed or stale' using errcode = '40001';
    end if;
    perform 1 from public.orders where id = request.order_id and status = 'paid' for update;
    if not found then raise exception 'Paid order required' using errcode = '22023'; end if;
    evidence := public.refund_evidence(request.order_id);
    if p_data->>'decision' = 'approve' and not coalesce((evidence->>'eligible')::boolean, false) and not (r = 'admin' and coalesce((p_data->>'goodwill')::boolean, false)) then
      raise exception 'Current refund evidence is not eligible' using errcode = '22023';
    end if;
    if coalesce((p_data->>'goodwill')::boolean, false) and r <> 'admin' then
      raise exception 'Only Admin can override' using errcode = '42501';
    end if;
    newstate := case when p_data->>'decision' = 'approve' then 'approved' else 'rejected' end;
    review_note_text := coalesce(nullif(trim(p_data->>'note'), ''), 'No additional note provided.');
    update public.refund_requests
    set state = newstate,
        reviewed_evidence = evidence,
        review_note = p_data->>'note',
        reviewed_by = p_actor,
        goodwill = coalesce((p_data->>'goodwill')::boolean, false),
        version = version + 1,
        updated_at = now()
    where id = target;
    insert into public.refund_decisions(request_id, actor_id, decision, note, evidence, goodwill)
    values (target, p_actor, newstate, review_note_text, evidence, coalesce((p_data->>'goodwill')::boolean, false));
    insert into public.notification_outbox(user_id, dedupe_key, subject, body)
    values (
      request.user_id,
      'refund:' || target || ':' || newstate,
      'Refund request update',
      'Your refund request is ' || newstate || '. '
      || case
        when newstate = 'approved' then 'Payment-provider processing has not started; approval is not settlement.'
        else 'Review note: ' || review_note_text
      end
    )
    on conflict (dedupe_key) do nothing;
  when 'goodwill_request' then
    perform 1 from public.orders where id = (p_data->>'orderId')::uuid and status = 'paid' for update;
    if not found then raise exception 'Paid order required' using errcode = '22023'; end if;
    evidence := public.refund_evidence((p_data->>'orderId')::uuid);
    insert into public.refund_requests(order_id, user_id, reason, requested_evidence, goodwill)
    select id, user_id, p_data->>'note', evidence, true from public.orders where id = (p_data->>'orderId')::uuid
    on conflict (order_id) do nothing
    returning id into target;
    if target is null then raise exception 'Refund request already exists' using errcode = '22023'; end if;
  when 'task_done' then
    target := (p_data->>'id')::uuid;
    update public.operations_tasks set state = 'done', note = p_data->>'note', completed_by = p_actor, completed_at = now() where id = target and state = 'open';
    if not found then raise exception 'Task unavailable' using errcode = '22023'; end if;
  else
    raise exception 'Unknown action' using errcode = '22023';
  end case;

  insert into public.audit_log(actor_id, action, target_type, target_id, details)
  values (p_actor, p_action, 'admin_operation', coalesce(target::text, course_id::text, 'settings'), jsonb_build_object('note', p_data->>'note', 'courseId', course_id, 'version', p_data->>'version'));
  return result || jsonb_build_object('id', coalesce(target, course_id), 'courseId', course_id);
end;
$$;

create or replace function public.coupon_discount(
  p_user uuid,
  p_course uuid,
  p_base integer,
  p_code text
) returns integer
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  c public.coupons;
  discount integer;
  used_total integer;
  used_user integer;
begin
  if nullif(trim(p_code), '') is null then return 0; end if;
  select * into c from public.coupons where code = upper(trim(p_code));
  if not found or not c.active then
    raise exception 'COUPON_INVALID: Coupon code is invalid or inactive.' using errcode = '22023';
  end if;
  if c.expires_at is not null and c.expires_at <= now() then
    raise exception 'COUPON_EXPIRED: This coupon has expired.' using errcode = '22023';
  end if;
  if c.course_id is not null and c.course_id <> p_course then
    raise exception 'COUPON_COURSE_MISMATCH: This coupon does not apply to this course.' using errcode = '22023';
  end if;
  select count(*) into used_total from public.coupon_redemptions
    where coupon_id = c.id and state in ('reserved', 'redeemed');
  select count(*) into used_user from public.coupon_redemptions
    where coupon_id = c.id and user_id = p_user and state in ('reserved', 'redeemed');
  if (c.total_limit is not null and used_total >= c.total_limit)
    or used_user >= c.per_user_limit
  then
    raise exception 'COUPON_LIMIT_REACHED: Coupon usage limit reached.' using errcode = '22023';
  end if;
  discount := case when c.kind = 'percent' then floor(p_base * c.value / 10000.0)::integer else c.value end;
  return least(greatest(discount, 0), p_base);
end;
$$;

create or replace function public.purchase_create_order(
  p_user uuid,
  p_course text,
  p_provider text,
  p_origin text default ''
) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  c public.courses;
  s public.site_settings;
  o public.orders;
  new_id uuid;
  tax integer;
  base integer;
  snapshot jsonb;
  idem text;
begin
  perform 1 from public.profiles where id = p_user and not blocked for update;
  if not found then raise exception 'Account denied' using errcode = '42501'; end if;
  if p_provider not in ('mock', 'razorpay', 'upi') or p_provider is null then
    raise exception 'Invalid provider' using errcode = '22023';
  end if;
  select * into c from public.courses where (slug = p_course or public.courses.id::text = p_course) and status = 'published' for share;
  if not found then raise exception 'Course unavailable' using errcode = '22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || c.id::text, 0));

  if public.purchase_has_access(p_user, c.id) then
    raise exception 'Already enrolled' using errcode = '23505';
  end if;
  update public.orders
  set status = 'cancelled'
  where user_id = p_user
    and course_id = c.id
    and status = 'pending'
    and purchase_provider = 'upi'
    and exists(select 1 from public.upi_intents i where i.order_id = public.orders.id and i.expires_at <= clock_timestamp());

  select * into o
  from public.orders
  where user_id = p_user and course_id = c.id and status = 'pending' and purchase_provider is not null
  order by created_at desc
  limit 1
  for update;

  if found then
    if o.purchase_provider = p_provider then return o.id; end if;
    if o.purchase_provider in ('razorpay', 'upi') then
      raise exception 'Check the existing real payment before retrying' using errcode = '22023';
    end if;
    update public.orders set status = 'cancelled' where public.orders.id = o.id;
  end if;

  select * into s from public.site_settings where public.site_settings.id = true for share;
  if p_provider in ('razorpay', 'upi') and s.gst_enabled then
    raise exception 'Approved GST invoice configuration required' using errcode = '22023';
  end if;
  base := coalesce(c.sale_price_paise, c.price_paise);
  if base < 100 then raise exception 'Minimum purchase is INR 1' using errcode = '22023'; end if;
  tax := case when s.gst_enabled then floor(base::numeric * s.gst_rate_bps / 10000)::integer else 0 end;

  select jsonb_build_object(
    'title', c.title,
    'slug', c.slug,
    'duration_seconds', coalesce(sum(l.duration_seconds) filter (where not l.is_preview), 0),
    'lessons', coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'duration_seconds', l.duration_seconds, 'is_preview', l.is_preview)), '[]'::jsonb)
  ) into snapshot
  from public.modules m join public.lessons l on l.module_id = m.id and l.published
  where m.course_id = c.id;

  idem := 'purchase:' || p_user || ':' || c.id;
  new_id := gen_random_uuid();
  insert into public.orders(
    id, user_id, course_id, purchase_provider, base_paise, tax_paise, total_paise,
    gst_enabled, gst_rate_bps, course_snapshot, billing_snapshot, refund_policy_snapshot, idempotency_key
  ) values (
    new_id, p_user, c.id, p_provider, base, tax, base + tax,
    s.gst_enabled, case when s.gst_enabled then s.gst_rate_bps else 0 end,
    snapshot,
    jsonb_build_object(
      'seller_name', s.business_name,
      'seller_address', s.business_address,
      'customer_name', (select full_name from public.profiles where public.profiles.id = p_user),
      'app_origin', p_origin
    ),
    jsonb_build_object('window_days', s.refund_window_days, 'watch_limit_percent', s.refund_watch_limit_percent),
    idem
  )
  on conflict (user_id, idempotency_key) where status = 'pending' and idempotency_key is not null do nothing
  returning id into new_id;

  if new_id is null then
    select id into new_id
    from public.orders
    where user_id = p_user and idempotency_key = idem and status = 'pending'
    order by created_at desc
    limit 1;
  end if;

  return new_id;
end;
$$;

create or replace function public.purchase_create_order(
  p_user uuid,
  p_course text,
  p_provider text,
  p_origin text,
  p_coupon text
) returns uuid
language plpgsql security definer set search_path='' as $$
declare
  oid uuid;
  c public.courses;
  d integer;
  cid uuid;
  o public.orders;
begin
  oid := public.purchase_create_order(p_user, p_course, p_provider, p_origin);
  select * into o from public.orders where id = oid for update;
  if o.provider_order_id is not null then
    if coalesce(o.course_snapshot->>'coupon_code', '') <> coalesce(upper(trim(p_coupon)), '') then
      raise exception 'COUPON_MISMATCH: Existing checkout has a different coupon.' using errcode = '22023';
    end if;
    return oid;
  end if;
  if exists(select 1 from public.coupon_redemptions where order_id = oid and state = 'reserved') then
    if nullif(trim(p_coupon), '') is not null and coalesce(o.course_snapshot->>'coupon_code', '') <> upper(trim(p_coupon)) then
      raise exception 'COUPON_MISMATCH: Existing checkout has a different coupon.' using errcode = '22023';
    end if;
    return oid;
  end if;
  if nullif(trim(p_coupon), '') is null then return oid; end if;

  select * into c from public.courses where id = o.course_id;
  d := public.coupon_discount(p_user, c.id, o.base_paise, p_coupon);
  if o.base_paise - d + o.tax_paise < 100 then
    raise exception 'COUPON_MIN_SUBTOTAL: Order total after coupon cannot be less than INR 1.' using errcode = '22023';
  end if;
  select id into cid from public.coupons where code = upper(trim(p_coupon));
  update public.orders
  set discount_paise = d,
      total_paise = base_paise - d + tax_paise,
      course_snapshot = course_snapshot || jsonb_build_object('coupon_code', upper(trim(p_coupon)), 'discount_paise', d)
  where id = oid;
  insert into public.coupon_redemptions(coupon_id, order_id, user_id, state)
  values (cid, oid, p_user, 'reserved');
  return oid;
end;
$$;

create or replace function public.purchase_release_claim(p_user uuid, p_order uuid, p_claim uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.orders
  where id = p_order
    and user_id = p_user
    and status = 'pending'
    and creation_claim = p_claim
    and provider_order_id is null
  for update;
  if not found then return; end if;
  update public.orders set creation_claim = null, creation_claim_until = null where id = p_order;
end;
$$;

revoke all on function
  public.purchase_settle(jsonb),
  public.admin_mutate(uuid, uuid, text, jsonb),
  public.coupon_discount(uuid, uuid, integer, text),
  public.purchase_create_order(uuid, text, text, text),
  public.purchase_create_order(uuid, text, text, text, text),
  public.purchase_release_claim(uuid, uuid, uuid)
  from public, anon, authenticated;

grant execute on function
  public.purchase_settle(jsonb),
  public.admin_mutate(uuid, uuid, text, jsonb),
  public.coupon_discount(uuid, uuid, integer, text),
  public.purchase_create_order(uuid, text, text, text),
  public.purchase_create_order(uuid, text, text, text, text),
  public.purchase_release_claim(uuid, uuid, uuid)
  to service_role;

notify pgrst, 'reload schema';
