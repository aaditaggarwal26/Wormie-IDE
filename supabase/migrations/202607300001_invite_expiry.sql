-- join_classroom already rejects invites past expires_at, but create_classroom and
-- rotate_classroom_invite inserted invites with a NULL expiry, so codes never lapsed.
-- New invites now expire 30 days after they are created.

create or replace function public.create_classroom(classroom_name text, classroom_description text default '')
returns table (classroom_id uuid, invite_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_classroom_id uuid := gen_random_uuid();
  new_invite_code text := replace(gen_random_uuid()::text, '-', '');
  normalized_name text := btrim(classroom_name);
  normalized_description text := coalesce(classroom_description, '');
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;
  if char_length(normalized_name) not between 1 and 120 then
    raise exception 'Classroom name must be between 1 and 120 characters.';
  end if;
  if char_length(normalized_description) > 1000 then
    raise exception 'Classroom description cannot exceed 1000 characters.';
  end if;

  insert into public.classrooms (id, name, description, owner_id)
  values (new_classroom_id, normalized_name, normalized_description, auth.uid());

  insert into public.classroom_members (classroom_id, user_id, role)
  values (new_classroom_id, auth.uid(), 'teacher');

  insert into public.classroom_invites (classroom_id, code, created_by, expires_at)
  values (new_classroom_id, new_invite_code, auth.uid(), now() + interval '30 days');

  return query select new_classroom_id, new_invite_code;
end;
$$;

create or replace function public.rotate_classroom_invite(target_classroom_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_invite_code text := replace(gen_random_uuid()::text, '-', '');
begin
  if not public.is_classroom_owner(target_classroom_id) then
    raise exception 'Only the classroom owner can replace its invitation.';
  end if;

  update public.classroom_invites
  set revoked_at = now()
  where classroom_id = target_classroom_id and revoked_at is null;

  insert into public.classroom_invites (classroom_id, code, created_by, expires_at)
  values (target_classroom_id, new_invite_code, auth.uid(), now() + interval '30 days');

  return new_invite_code;
end;
$$;

revoke all on function public.create_classroom(text, text) from public, anon, authenticated, service_role;
revoke all on function public.rotate_classroom_invite(uuid) from public, anon, authenticated, service_role;

grant execute on function public.create_classroom(text, text) to authenticated;
grant execute on function public.rotate_classroom_invite(uuid) to authenticated;
