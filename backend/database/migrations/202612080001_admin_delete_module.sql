create or replace function public.admin_delete_module(
  p_actor uuid,
  p_session uuid,
  p_course uuid,
  p_module uuid,
  p_version integer
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare current_version integer;
begin
  perform public.admin_guard(p_actor, p_session, true);
  select c.version into current_version
  from public.courses c
  join public.modules m on m.course_id = c.id
  where c.id = p_course and m.id = p_module
  for update;
  if current_version is null then raise exception 'Module missing' using errcode = '22023'; end if;
  if current_version <> p_version then raise exception 'Version conflict' using errcode = '40001'; end if;
  if exists(
    select 1 from public.lesson_progress lp
    join public.lessons l on l.id = lp.lesson_id
    where l.module_id = p_module
  ) or exists(
    select 1 from public.order_watch_ranges owr
    join public.lessons l on l.id = owr.lesson_id
    where l.module_id = p_module
  ) then
    raise exception 'Module has learner history' using errcode = '22023';
  end if;
  delete from public.lesson_resources
  where lesson_id in (select id from public.lessons where module_id = p_module);
  delete from public.lesson_assets
  where lesson_id in (select id from public.lessons where module_id = p_module);
  delete from public.lessons where module_id = p_module;
  delete from public.modules where id = p_module;
  update public.courses set version = version + 1, updated_at = now() where id = p_course;
  return jsonb_build_object('courseId', p_course);
end;
$$;
