do $$
declare
  v_count integer;
begin
  select count(*) into v_count
  from public.employee_roles
  where lower(name) = 'marketing'
    and system_role = 'NONE';

  if v_count <> 1 then
    raise exception 'Expected exactly one Marketing role with system_role NONE; found %.', v_count;
  end if;

  update public.employee_roles
  set system_role = 'GROWTH',
      dashboard = 'marketing-growth'
  where lower(name) = 'marketing'
    and system_role = 'NONE';
end $$;