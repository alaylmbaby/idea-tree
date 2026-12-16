-- 라플 아이디어 트리 · Supabase 설정
-- Supabase 대시보드 > SQL Editor 에 이 파일 전체를 붙여 넣고 Run 하세요. (한 번만)

-- 1. 테이블 -------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  real_name text not null,
  nick text not null default '',
  created_at timestamptz not null default now()
);
create unique index if not exists profiles_real_name_key on public.profiles (real_name);

create table if not exists public.admins (
  user_id uuid primary key references auth.users on delete cascade
);

create table if not exists public.config (
  id int primary key default 1 check (id = 1),
  deadline timestamptz not null default '2026-12-18 18:00:00+09',
  published boolean not null default false
);
insert into public.config (id) values (1) on conflict do nothing;

create table if not exists public.ideas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null check (char_length(title) between 1 and 80),
  body text not null check (char_length(body) between 1 and 5000),
  links jsonb not null default '[]',
  files jsonb not null default '[]',
  color int not null default 0,
  x real,
  y real,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  to_name text not null default '모두에게' check (char_length(to_name) <= 30),
  body text not null check (char_length(body) between 1 and 600),
  gift int not null default 0,
  anonymous boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.refs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null default '',
  links jsonb not null default '[]',
  files jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. 도우미 함수 ----------------------------------------------------------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid())
$$;

create or replace function public.is_open() returns boolean
language sql stable security definer set search_path = public as $$
  select now() < (select deadline from config where id = 1)
$$;

create or replace function public.is_published() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select published from config where id = 1), false)
$$;

-- 가입하면 프로필을 자동으로 만든다 (실명, 닉네임은 가입 화면에서 받은 값)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, real_name, nick)
  values (new.id,
          coalesce(nullif(new.raw_user_meta_data->>'real_name', ''), split_part(new.email, '@', 1)),
          coalesce(new.raw_user_meta_data->>'nick', ''));
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- 3. 접근 규칙 (RLS) -------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.admins   enable row level security;
alter table public.config   enable row level security;
alter table public.ideas    enable row level security;
alter table public.cards    enable row level security;
alter table public.refs     enable row level security;

drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated using (id = auth.uid() or is_admin());
drop policy if exists "profiles update own" on public.profiles;
create policy "profiles update own" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "admins read" on public.admins;
create policy "admins read" on public.admins for select to authenticated using (user_id = auth.uid() or is_admin());

drop policy if exists "config read" on public.config;
create policy "config read" on public.config for select using (true);
drop policy if exists "config admin" on public.config;
create policy "config admin" on public.config for update to authenticated using (is_admin()) with check (is_admin());

-- 아이디어: 마감 전에는 본인과 운영진만 내용을 본다. 공개하면 로그인한 모두가 본다.
drop policy if exists "ideas read" on public.ideas;
create policy "ideas read" on public.ideas for select to authenticated using (user_id = auth.uid() or is_admin() or is_published());
drop policy if exists "ideas insert" on public.ideas;
create policy "ideas insert" on public.ideas for insert to authenticated with check (user_id = auth.uid() and (is_open() or is_admin()));
drop policy if exists "ideas update" on public.ideas;
create policy "ideas update" on public.ideas for update to authenticated using ((user_id = auth.uid() and is_open()) or is_admin()) with check ((user_id = auth.uid() and is_open()) or is_admin());
drop policy if exists "ideas delete" on public.ideas;
create policy "ideas delete" on public.ideas for delete to authenticated using ((user_id = auth.uid() and is_open()) or is_admin());

-- 카드: 직접 읽기는 본인과 운영진만. 모두에게는 card_list() 로 보낸 사람을 가려서 보여 준다.
drop policy if exists "cards read" on public.cards;
create policy "cards read" on public.cards for select to authenticated using (user_id = auth.uid() or is_admin());
drop policy if exists "cards insert" on public.cards;
create policy "cards insert" on public.cards for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "cards delete" on public.cards;
create policy "cards delete" on public.cards for delete to authenticated using (user_id = auth.uid() or is_admin());

drop policy if exists "refs read" on public.refs;
create policy "refs read" on public.refs for select to authenticated using (true);
drop policy if exists "refs admin write" on public.refs;
create policy "refs admin write" on public.refs for all to authenticated using (is_admin()) with check (is_admin());

-- 4. 화면용 함수 -----------------------------------------------------------
-- 트리 위 오너먼트: 위치와 닉네임만 (내용은 없음)
create or replace function public.tree_ornaments()
returns table (id uuid, x real, y real, color int, nick text, mine boolean)
language sql stable security definer set search_path = public as $$
  select i.id, i.x, i.y, i.color, coalesce(p.nick, ''), i.user_id = auth.uid()
  from ideas i left join profiles p on p.id = i.user_id
  where i.x is not null and auth.uid() is not null
  order by i.created_at
$$;

-- 카드 목록: 익명 카드는 보낸 사람을 숨긴다
create or replace function public.card_list()
returns table (id uuid, to_name text, body text, gift int, from_name text, mine boolean, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.to_name, c.body, c.gift,
         case when c.anonymous then '익명' else coalesce(nullif(p.nick, ''), '익명') end,
         c.user_id = auth.uid(), c.created_at
  from cards c left join profiles p on p.id = c.user_id
  where auth.uid() is not null
  order by c.created_at desc
$$;

-- 공개된 아이디어 (공개 후, 또는 운영진)
create or replace function public.idea_gallery()
returns table (id uuid, title text, body text, links jsonb, files jsonb, color int, nick text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select i.id, i.title, i.body, i.links, i.files, i.color, coalesce(p.nick, ''), i.created_at
  from ideas i left join profiles p on p.id = i.user_id
  where auth.uid() is not null and (is_published() or is_admin())
  order by i.created_at
$$;

-- 로그인 전 첫 화면 숫자
create or replace function public.tree_stats()
returns table (ideas bigint, people bigint, cards bigint)
language sql stable security definer set search_path = public as $$
  select (select count(*) from ideas where x is not null),
         (select count(distinct user_id) from ideas where x is not null),
         (select count(*) from cards)
$$;

-- 운영진 내보내기 (실명 포함)
create or replace function public.admin_export()
returns table (id uuid, title text, body text, links jsonb, files jsonb, nick text, real_name text, created_at timestamptz, updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select i.id, i.title, i.body, i.links, i.files, coalesce(p.nick, ''), coalesce(p.real_name, ''), i.created_at, i.updated_at
  from ideas i left join profiles p on p.id = i.user_id
  where is_admin()
  order by i.created_at
$$;

create or replace function public.admin_cards()
returns table (id uuid, to_name text, body text, gift int, anonymous boolean, nick text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.to_name, c.body, c.gift, c.anonymous, case when c.anonymous then '' else coalesce(p.nick, '') end, c.created_at
  from cards c left join profiles p on p.id = c.user_id
  where is_admin()
  order by c.created_at
$$;

-- 운영진 지정: SQL Editor 에서만 실행 (예: select make_admin('홍길동');)
create or replace function public.make_admin(p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  select id into uid from profiles where real_name = p_name;
  if uid is null then return '먼저 사이트에서 가입해 주세요: ' || p_name; end if;
  insert into admins (user_id) values (uid) on conflict do nothing;
  return '운영진 지정 완료: ' || p_name;
end $$;
revoke all on function public.make_admin(text) from public, anon, authenticated;

-- 비밀번호 초기화: SQL Editor 에서만 실행 (예: select reset_password('홍길동', '새비밀번호123');)
create or replace function public.reset_password(p_name text, p_pw text) returns text
language plpgsql security definer set search_path = public, auth, extensions as $$
declare uid uuid;
begin
  select id into uid from public.profiles where real_name = p_name;
  if uid is null then return '없는 이름: ' || p_name; end if;
  update auth.users set encrypted_password = crypt(p_pw, gen_salt('bf')), updated_at = now() where id = uid;
  return '비밀번호를 바꿨어요: ' || p_name;
end $$;
revoke all on function public.reset_password(text, text) from public, anon, authenticated;

-- 5. 파일 저장소 -----------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

drop policy if exists "attach upload own folder" on storage.objects;
create policy "attach upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "attach read" on storage.objects;
create policy "attach read" on storage.objects for select to authenticated
  using (bucket_id = 'attachments');
drop policy if exists "attach delete own" on storage.objects;
create policy "attach delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and (owner = auth.uid() or public.is_admin()));
