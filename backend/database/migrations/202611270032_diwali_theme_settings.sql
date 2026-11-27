alter table public.site_settings
  add column if not exists diwali_theme_enabled boolean not null default true,
  add column if not exists diwali_theme_starts_at timestamptz,
  add column if not exists diwali_theme_ends_at timestamptz;

alter table public.site_settings
  drop constraint if exists site_settings_diwali_theme_window_valid;

alter table public.site_settings
  add constraint site_settings_diwali_theme_window_valid
  check (
    diwali_theme_starts_at is null
    or diwali_theme_ends_at is null
    or diwali_theme_ends_at > diwali_theme_starts_at
  );

create or replace function public.admin_mutate(p_actor uuid,p_session uuid,p_action text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare r text;target uuid;course_id uuid;current_version integer;result jsonb:='{}';rec record;
 c public.courses;request public.refund_requests;evidence jsonb;setting public.site_settings;newstate text;
begin
 r:=public.admin_guard(p_actor,p_session,p_action not in('grant','refund_decide'));
 if p_action in('course_save','course_state','module_save','lesson_save','reorder') then
   course_id:=nullif(p_data->>'courseId','')::uuid;
   if course_id is not null then
     select * into c from public.courses where id=course_id for update;
     if not found then raise exception 'Course missing' using errcode='22023';end if;
     if c.version<>(p_data->>'version')::integer then raise exception 'Version conflict' using errcode='40001';end if;
   end if;
 end if;
 case p_action
 when 'course_save' then
   if course_id is null then
     insert into public.courses(slug,title,description,price_paise,sale_price_paise,level,language,thumbnail_url,outcomes,audience,prerequisites,artwork,access_period,access_unit)
     values(p_data->>'slug',p_data->>'title',p_data->>'description',(p_data->>'price_paise')::integer,nullif(p_data->>'sale_price_paise','')::integer,p_data->>'level',p_data->>'language',nullif(p_data->>'thumbnail_url',''),p_data->'outcomes',p_data->>'audience',p_data->>'prerequisites',p_data->>'artwork',coalesce((p_data->>'access_period')::integer,1),coalesce(p_data->>'access_unit','months'))returning id into course_id;
   else
     update public.courses set title=p_data->>'title',slug=p_data->>'slug',description=p_data->>'description',price_paise=(p_data->>'price_paise')::integer,
     sale_price_paise=nullif(p_data->>'sale_price_paise','')::integer,level=p_data->>'level',language=p_data->>'language',thumbnail_url=nullif(p_data->>'thumbnail_url',''),
     outcomes=p_data->'outcomes',audience=p_data->>'audience',prerequisites=p_data->>'prerequisites',artwork=p_data->>'artwork',access_period=coalesce((p_data->>'access_period')::integer,c.access_period),access_unit=coalesce(p_data->>'access_unit',c.access_unit),version=version+1,updated_at=now() where id=course_id;
   end if;target:=course_id;
 when 'course_state' then
   if p_data->>'status'='published' and not exists(select 1 from public.lessons l join public.modules m on m.id=l.module_id where m.course_id=course_id and l.published) then raise exception 'Publish lessons first' using errcode='22023';end if;
   update public.courses set status=p_data->>'status',version=version+1,updated_at=now()where id=course_id;target:=course_id;
 when 'module_save' then
   target:=nullif(p_data->>'id','')::uuid;
   if target is null then insert into public.modules(course_id,title,position)select course_id,p_data->>'title',coalesce(max(m.position)+1,0)from public.modules m where m.course_id=course_id returning id into target;
   else update public.modules m set title=p_data->>'title' where m.id=target and m.course_id=course_id;if not found then raise exception 'Module mismatch' using errcode='22023';end if;end if;
   update public.courses set version=version+1,updated_at=now()where id=course_id;
 when 'lesson_save' then
   perform 1 from public.modules m where m.id=(p_data->>'moduleId')::uuid and m.course_id=course_id;
   if not found then raise exception 'Module mismatch' using errcode='22023';end if;
   target:=nullif(p_data->>'id','')::uuid;
   if target is null then
     insert into public.lessons(module_id,title,position,duration_seconds,is_preview,published)
     select (p_data->>'moduleId')::uuid,p_data->>'title',coalesce(max(l.position)+1,0),(p_data->>'duration_seconds')::integer,(p_data->>'is_preview')::boolean,(p_data->>'published')::boolean
     from public.lessons l where l.module_id=(p_data->>'moduleId')::uuid returning id into target;
   else
     perform 1 from public.lessons l where l.id=target and l.module_id=(p_data->>'moduleId')::uuid;
     if not found then raise exception 'Lesson mismatch' using errcode='22023';end if;
     if exists(select 1 from public.lesson_progress where lesson_id=target) and exists(select 1 from public.lesson_assets a join public.lessons l on l.id=a.lesson_id where a.lesson_id=target and (a.provider_video_id is distinct from p_data->>'videoId' or l.duration_seconds<>(p_data->>'duration_seconds')::integer or l.is_preview is distinct from (p_data->>'is_preview')::boolean)) then
       raise exception 'Consumed video version is immutable; add a new lesson instead' using errcode='22023';end if;
     update public.lessons set title=p_data->>'title',duration_seconds=(p_data->>'duration_seconds')::integer,is_preview=(p_data->>'is_preview')::boolean,published=(p_data->>'published')::boolean where id=target;
   end if;
   insert into public.lesson_assets(lesson_id,provider_video_id,notes,provider_status,verified_at,verified_duration)
   values(target,coalesce(p_data->>'videoId',''),p_data->>'notes',p_data->>'provider_status',case when p_data->>'provider_status'='ready' then now()else null end,nullif(p_data->>'verified_duration','')::integer)
   on conflict(lesson_id)do update set provider_video_id=excluded.provider_video_id,notes=excluded.notes,provider_status=excluded.provider_status,verified_at=excluded.verified_at,verified_duration=excluded.verified_duration;
   delete from public.lesson_resources where lesson_id=target;
   for rec in select value,ordinality from jsonb_array_elements(coalesce(p_data->'resources','[]'))with ordinality loop
     insert into public.lesson_resources(lesson_id,title,content,position)values(target,rec.value->>'title',rec.value->>'content',rec.ordinality-1);
   end loop;
   update public.courses set version=version+1,updated_at=now()where id=course_id;
 when 'reorder' then
   if p_data->>'kind'='modules' then
     if (select count(*)from public.modules m where m.course_id=course_id)<>jsonb_array_length(p_data->'ids') or exists(select 1 from jsonb_array_elements_text(p_data->'ids')v where not exists(select 1 from public.modules m where m.id=v::uuid and m.course_id=course_id)) then raise exception 'Incomplete order' using errcode='22023';end if;
     update public.modules m set position=m.position+100000 where m.course_id=course_id;
     for rec in select value,ordinality from jsonb_array_elements_text(p_data->'ids')with ordinality loop update public.modules set position=rec.ordinality-1 where id=rec.value::uuid;end loop;
   else
     perform 1 from public.modules m where m.id=(p_data->>'moduleId')::uuid and m.course_id=course_id;if not found then raise exception 'Module mismatch' using errcode='22023';end if;
     if (select count(*)from public.lessons where module_id=(p_data->>'moduleId')::uuid)<>jsonb_array_length(p_data->'ids') or exists(select 1 from jsonb_array_elements_text(p_data->'ids')v where not exists(select 1 from public.lessons l where l.id=v::uuid and l.module_id=(p_data->>'moduleId')::uuid)) then raise exception 'Incomplete order' using errcode='22023';end if;
     update public.lessons set position=position+100000 where module_id=(p_data->>'moduleId')::uuid;
     for rec in select value,ordinality from jsonb_array_elements_text(p_data->'ids')with ordinality loop update public.lessons set position=rec.ordinality-1 where id=rec.value::uuid;end loop;
   end if;
   target:=course_id;update public.courses set version=version+1,updated_at=now()where id=course_id;
 when 'grant' then
   target:=(p_data->>'userId')::uuid;course_id:=(p_data->>'courseId')::uuid;
   perform 1 from public.profiles where id=target for update;if not found then raise exception 'User missing' using errcode='22023';end if;
   perform 1 from public.courses where id=course_id and status='published';if not found then raise exception 'Publish course first' using errcode='22023';end if;
   if not exists(select 1 from public.enrollments e where e.user_id=target and e.course_id=course_id and e.source='manual' and e.active and e.revoked_at is null and e.expires_at>now())then
   insert into public.enrollments(user_id,course_id,source)values(target,course_id,'manual');end if;
 when 'revoke' then
   target:=(p_data->>'enrollmentId')::uuid;
   update public.enrollments set active=false,revoked_at=now()where id=target and active and revoked_at is null;
   if not found then raise exception 'Enrollment missing' using errcode='22023';end if;
 when 'block','logout_student' then
   target:=(p_data->>'userId')::uuid;
   perform 1 from public.profiles where id=target and role='student' for update;if not found then raise exception 'Only student accounts can be changed here' using errcode='22023';end if;
   if p_action='block' then update public.profiles set blocked=(p_data->>'blocked')::boolean where id=target;end if;
   if p_action='logout_student' or coalesce((p_data->>'blocked')::boolean,false)then perform public.auth_revoke_devices(target,p_session,null,true);end if;
 when 'settings' then
   select * into setting from public.site_settings where id=true for update;
   if setting.version<>(p_data->>'version')::integer then raise exception 'Version conflict' using errcode='40001';end if;
   update public.site_settings set gst_enabled=(p_data->>'gst_enabled')::boolean,gst_rate_bps=(p_data->>'gst_rate_bps')::integer,gstin=nullif(p_data->>'gstin',''),
   device_limit=(p_data->>'device_limit')::integer,refund_window_days=(p_data->>'refund_window_days')::integer,refund_watch_limit_percent=(p_data->>'refund_watch_limit_percent')::integer,
   public_telegram_url=nullif(p_data->>'public_telegram_url',''),public_instagram_url=nullif(p_data->>'public_instagram_url',''),private_telegram_url=nullif(p_data->>'private_telegram_url',''),private_invite_expires_at=nullif(p_data->>'private_invite_expires_at','')::timestamptz,
   business_name=p_data->>'business_name',business_address=p_data->>'business_address',support_email=nullif(p_data->>'support_email',''),
   diwali_theme_enabled=coalesce((p_data->>'diwali_theme_enabled')::boolean,true),
   diwali_theme_starts_at=nullif(p_data->>'diwali_theme_starts_at','')::timestamptz,
   diwali_theme_ends_at=nullif(p_data->>'diwali_theme_ends_at','')::timestamptz,
   version=version+1,updated_at=now()where id=true;
   update public.device_sessions set revoked_at=now()where id in(
    select d.id from(select d.id,row_number()over(partition by d.user_id order by d.last_active_at desc,d.id)as position
    from public.device_sessions d join public.profiles p on p.id=d.user_id join auth.sessions a on a.id=d.auth_session_id
    where d.admitted_at is not null and d.revoked_at is null and d.expires_at>now()and a.created_at>p.sessions_invalid_before and(a.not_after is null or a.not_after>now()))d
    where d.position>(p_data->>'device_limit')::integer);
   result:=jsonb_build_object('saved',true);
 when 'content' then
   update public.site_content set document=p_data->'document',version=version+1,updated_at=now()where id=true and version=(p_data->>'version')::integer;
   if not found then raise exception 'Version conflict' using errcode='40001';end if;
 when 'coupon' then
   target:=nullif(p_data->>'id','')::uuid;
   if target is null then insert into public.coupons(code,kind,value,course_id,expires_at,total_limit,per_user_limit,active)
   values(p_data->>'code',p_data->>'kind',(p_data->>'value')::integer,nullif(p_data->>'courseId','')::uuid,nullif(p_data->>'expiresAt','')::timestamptz,nullif(p_data->>'totalLimit','')::integer,(p_data->>'perUserLimit')::integer,(p_data->>'active')::boolean)returning id into target;
   else update public.coupons set code=p_data->>'code',kind=p_data->>'kind',value=(p_data->>'value')::integer,course_id=nullif(p_data->>'courseId','')::uuid,expires_at=nullif(p_data->>'expiresAt','')::timestamptz,total_limit=nullif(p_data->>'totalLimit','')::integer,per_user_limit=(p_data->>'perUserLimit')::integer,active=(p_data->>'active')::boolean,version=version+1 where id=target and version=(p_data->>'version')::integer;if not found then raise exception 'Version conflict' using errcode='40001';end if;end if;
 when 'refund_decide' then
   target:=(p_data->>'id')::uuid;select * into request from public.refund_requests where id=target for update;
   if not found or request.state not in('requested','failed') or request.version<>(p_data->>'version')::integer then raise exception 'Refund already reviewed or stale' using errcode='40001';end if;
   perform 1 from public.orders where id=request.order_id and status='paid' for update;if not found then raise exception 'Paid order required' using errcode='22023';end if;evidence:=public.refund_evidence(request.order_id);
   if p_data->>'decision'='approve' and not coalesce((evidence->>'eligible')::boolean,false) and not(r='admin' and coalesce((p_data->>'goodwill')::boolean,false))then raise exception 'Current refund evidence is not eligible' using errcode='22023';end if;
   if coalesce((p_data->>'goodwill')::boolean,false)and r<>'admin' then raise exception 'Only Admin can override' using errcode='42501';end if;
   newstate:=case when p_data->>'decision'='approve' then 'approved'else 'rejected'end;
   update public.refund_requests set state=newstate,reviewed_evidence=evidence,review_note=p_data->>'note',reviewed_by=p_actor,goodwill=coalesce((p_data->>'goodwill')::boolean,false),version=version+1,updated_at=now()where id=target;
   insert into public.refund_decisions(request_id,actor_id,decision,note,evidence,goodwill)values(target,p_actor,newstate,p_data->>'note',evidence,coalesce((p_data->>'goodwill')::boolean,false));
   insert into public.notification_outbox(user_id,dedupe_key,subject,body)values(request.user_id,'refund:'||target||':'||newstate,'Refund request update','Your refund request is '||newstate||'. '||case when newstate='approved' then 'Payment-provider processing has not started; approval is not settlement.'else 'Review note: '||(p_data->>'note')end)on conflict(dedupe_key)do nothing;
 when 'goodwill_request' then
   perform 1 from public.orders where id=(p_data->>'orderId')::uuid and status='paid'for update;if not found then raise exception 'Paid order required'using errcode='22023';end if;
   evidence:=public.refund_evidence((p_data->>'orderId')::uuid);
   insert into public.refund_requests(order_id,user_id,reason,requested_evidence,goodwill)
   select id,user_id,p_data->>'note',evidence,true from public.orders where id=(p_data->>'orderId')::uuid
   on conflict(order_id)do nothing returning id into target;
   if target is null then raise exception 'Refund request already exists'using errcode='22023';end if;
 when 'task_done' then
   target:=(p_data->>'id')::uuid;update public.operations_tasks set state='done',note=p_data->>'note',completed_by=p_actor,completed_at=now()where id=target and state='open';if not found then raise exception 'Task unavailable'using errcode='22023';end if;
 else raise exception 'Unknown action'using errcode='22023';
 end case;
 insert into public.audit_log(actor_id,action,target_type,target_id,details)values(p_actor,p_action,'admin_operation',coalesce(target::text,course_id::text,'settings'),jsonb_build_object('note',p_data->>'note','courseId',course_id,'version',p_data->>'version'));
 return result||jsonb_build_object('id',coalesce(target,course_id),'courseId',course_id);
end;$$;
