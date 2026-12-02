-- Member accounts and avatars.
-- One profile per manager NAME, so it carries across seasons.
create table public.profiles (
  manager_name text primary key,
  user_id      uuid unique references auth.users (id) on delete set null,
  avatar_url   text,
  updated_at   timestamptz not null default now()
);

-- Emails the commissioner has invited. Not readable by anyone but the commissioner.
create table public.invites (
  email        text primary key check (email = lower(email)),
  manager_name text not null references public.profiles (manager_name) on delete cascade,
  created_at   timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.invites  enable row level security;

create policy "read profiles" on public.profiles for select to anon, authenticated using (true);
create policy "commissioner manages profiles" on public.profiles
  for all to authenticated using (public.is_commissioner()) with check (public.is_commissioner());
create policy "manager edits own profile" on public.profiles
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "commissioner manages invites" on public.invites
  for all to authenticated using (public.is_commissioner()) with check (public.is_commissioner());

grant select on public.profiles to anon, authenticated;
grant insert, delete on public.profiles to authenticated;
-- Signed-in users can change only the picture; linking an account goes through claim_profile().
grant update (avatar_url, updated_at) on public.profiles to authenticated;
grant select, insert, update, delete on public.invites to authenticated;
grant select, insert, update, delete on public.profiles, public.invites to service_role;

insert into public.profiles (manager_name)
select distinct name from public.managers on conflict do nothing;

-- Links the signed-in user to the profile they were invited as.
create or replace function public.claim_profile()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  mail text := lower(coalesce(auth.jwt() ->> 'email', ''));
  who  text;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.';
  end if;
  select manager_name into who from public.profiles where user_id = auth.uid();
  if who is not null then return who; end if;

  select manager_name into who from public.invites where email = mail;
  if who is null then return null; end if;

  update public.profiles set user_id = auth.uid(), updated_at = now()
   where manager_name = who and user_id is null;
  if not found then
    raise exception 'That manager is already linked to another account.';
  end if;
  delete from public.invites where email = mail;
  return who;
end;
$$;
revoke all on function public.claim_profile() from public, anon;
grant execute on function public.claim_profile() to authenticated;

-- Avatar storage: public images, each person writes only inside their own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 1048576, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "avatars insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars update own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars read own" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
