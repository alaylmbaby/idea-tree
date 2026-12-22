-- 라플 아이디어 트리 · Supabase 설정
-- Supabase 대시보드 > SQL Editor 에 이 파일 전체를 붙여 넣고 Run 하세요.
-- 여러 번 실행해도 안전합니다. 사이트가 업데이트되면 최신 파일로 다시 Run 하세요. (데이터는 지워지지 않아요)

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

-- Q&A: 질문과 답
create table if not exists public.qna (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create table if not exists public.qna_answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.qna on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

-- 닉네임: 가입 순서대로 루돌프1, 루돌프2 … (자동 배정, 바꿀 수 없음)
create sequence if not exists public.nick_seq;
do $$
declare m int; r record;
begin
  select coalesce(max((substring(nick from '^루돌프([0-9]+)$'))::int), 0) into m from public.profiles;
  if m > 0 then perform setval('public.nick_seq', greatest(m, (select last_value from public.nick_seq)), true); end if;
  for r in select id from public.profiles where nick !~ '^루돌프[0-9]+$' order by created_at loop
    update public.profiles set nick = '루돌프' || nextval('public.nick_seq') where id = r.id;
  end loop;
end $$;
create unique index if not exists profiles_nick_key on public.profiles (nick);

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
-- 루돌프 캐릭터: 가입할 때 1~20번 중 아직 아무도 안 가진 번호를 무작위로 배정 (바꿀 수 없음)
alter table public.profiles add column if not exists avatar int;
drop function if exists public.pick_avatar();
create or replace function public.pick_avatar(p_want int default null) returns int
language plpgsql volatile security definer set search_path = public as $$
declare n int;
begin
  perform pg_advisory_xact_lock(424242);
  if p_want between 1 and 20 and not exists (select 1 from profiles where avatar = p_want) then return p_want; end if;
  select g into n from generate_series(1, 20) g
   where g not in (select avatar from profiles where avatar is not null)
   order by random() limit 1;
  return coalesce(n, 1 + floor(random() * 20)::int);
end $$;
revoke all on function public.pick_avatar(int) from public, anon, authenticated;
-- 회원가입 화면 미리보기용: 아직 아무도 안 가진 캐릭터 하나를 무작위로 보여 준다 (가입할 때 이 번호로 배정 시도)
create or replace function public.preview_avatar() returns int
language sql volatile security definer set search_path = public as $$
  select coalesce((select g from generate_series(1, 20) g
                    where g not in (select avatar from profiles where avatar is not null)
                    order by random() limit 1), 1 + floor(random() * 20)::int)
$$;
do $$
declare r record;
begin
  for r in select id from public.profiles where avatar is null order by created_at loop
    update public.profiles set avatar = public.pick_avatar() where id = r.id;
  end loop;
end $$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, real_name, nick, avatar)
  values (new.id,
          coalesce(nullif(new.raw_user_meta_data->>'real_name', ''), split_part(new.email, '@', 1)),
          '루돌프' || nextval('public.nick_seq'),
          public.pick_avatar(case when (new.raw_user_meta_data->>'avatar') ~ '^[0-9]{1,2}$' then (new.raw_user_meta_data->>'avatar')::int end));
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
alter table public.qna      enable row level security;
alter table public.qna_answers enable row level security;

drop policy if exists "profiles read" on public.profiles;
create policy "profiles read" on public.profiles for select to authenticated using (id = auth.uid() or is_admin());
drop policy if exists "profiles update own" on public.profiles;  -- 닉네임은 고정이라 수정 불가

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

drop policy if exists "qna read" on public.qna;
create policy "qna read" on public.qna for select to authenticated using (true);
drop policy if exists "qna insert" on public.qna;
create policy "qna insert" on public.qna for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "qna delete" on public.qna;
create policy "qna delete" on public.qna for delete to authenticated using (user_id = auth.uid() or is_admin());
drop policy if exists "qna_a read" on public.qna_answers;
create policy "qna_a read" on public.qna_answers for select to authenticated using (true);
drop policy if exists "qna_a insert" on public.qna_answers;
create policy "qna_a insert" on public.qna_answers for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "qna_a delete" on public.qna_answers;
create policy "qna_a delete" on public.qna_answers for delete to authenticated using (user_id = auth.uid() or is_admin());

-- 4. 화면용 함수 -----------------------------------------------------------
-- Q&A 목록 (닉네임, 운영진 여부 포함)
drop function if exists public.qna_list();
create or replace function public.qna_list()
returns table (id uuid, body text, nick text, avatar int, staff boolean, mine boolean, created_at timestamptz, answers jsonb)
language sql stable security definer set search_path = public as $$
  select q.id, q.body, coalesce(p.nick, ''), p.avatar, exists (select 1 from admins ad where ad.user_id = q.user_id),
         coalesce(q.user_id = auth.uid(), false), q.created_at,
         coalesce((select jsonb_agg(jsonb_build_object(
                     'id', a.id, 'body', a.body, 'nick', coalesce(pa.nick, ''), 'avatar', pa.avatar,
                     'staff', exists (select 1 from admins ad2 where ad2.user_id = a.user_id),
                     'mine', coalesce(a.user_id = auth.uid(), false), 'created_at', a.created_at) order by a.created_at)
                   from qna_answers a left join profiles pa on pa.id = a.user_id
                   where a.question_id = q.id), '[]'::jsonb)
  from qna q left join profiles p on p.id = q.user_id
  order by q.created_at desc
$$;

-- 회원가입 화면에 보여 줄 다음 닉네임 (미리보기)
create or replace function public.next_nick() returns text
language sql stable security definer set search_path = public as $$
  select '루돌프' || (case when is_called then last_value + 1 else last_value end) from public.nick_seq
$$;

-- 트리 위 오너먼트: 위치와 닉네임만 (내용은 없음)
-- 트리에 안 달린 아이디어는 자동으로 트리 위 빈자리에 단다 (위치는 나중에 본인이 옮길 수 있음)
create or replace function public.auto_spot() returns real[]
language plpgsql volatile security definer set search_path = public as $$
declare pts real[] := array[array[0.486,0.214],array[0.542,0.214],array[0.431,0.251],array[0.486,0.251],array[0.542,0.251],array[0.486,0.288],array[0.542,0.288],array[0.431,0.325],array[0.486,0.325],array[0.542,0.325],array[0.597,0.325],array[0.375,0.363],array[0.431,0.363],array[0.486,0.363],array[0.542,0.363],array[0.597,0.363],array[0.375,0.4],array[0.431,0.4],array[0.486,0.4],array[0.542,0.4],array[0.597,0.4],array[0.375,0.437],array[0.431,0.437],array[0.486,0.437],array[0.542,0.437],array[0.597,0.437],array[0.653,0.437],array[0.319,0.474],array[0.375,0.474],array[0.431,0.474],array[0.486,0.474],array[0.542,0.474],array[0.597,0.474],array[0.653,0.474],array[0.319,0.511],array[0.375,0.511],array[0.431,0.511],array[0.486,0.511],array[0.542,0.511],array[0.597,0.511],array[0.653,0.511],array[0.264,0.549],array[0.319,0.549],array[0.375,0.549],array[0.431,0.549],array[0.486,0.549],array[0.542,0.549],array[0.597,0.549],array[0.653,0.549],array[0.708,0.549],array[0.319,0.586],array[0.375,0.586],array[0.431,0.586],array[0.486,0.586],array[0.542,0.586],array[0.597,0.586],array[0.653,0.586],array[0.708,0.586],array[0.264,0.623],array[0.319,0.623],array[0.375,0.623],array[0.431,0.623],array[0.486,0.623],array[0.542,0.623],array[0.597,0.623],array[0.653,0.623],array[0.708,0.623],array[0.764,0.623],array[0.208,0.66],array[0.264,0.66],array[0.319,0.66],array[0.375,0.66],array[0.431,0.66],array[0.486,0.66],array[0.542,0.66],array[0.597,0.66],array[0.653,0.66],array[0.708,0.66],array[0.764,0.66],array[0.819,0.66]]::real[]; i int; best real[]; cand real[]; d real;
begin
  for i in select g from generate_series(1, array_length(pts, 1)) g order by random() loop
    cand := array[pts[i][1], pts[i][2]];
    select min(sqrt(power(x - cand[1], 2) + power(y - cand[2], 2))) into d from ideas where x is not null;
    if d is null or d > 0.06 then return cand; end if;
    if best is null then best := cand; end if;
  end loop;
  return best;
end $$;
revoke all on function public.auto_spot() from public, anon, authenticated;

create or replace function public.ideas_autoplace() returns trigger
language plpgsql security definer set search_path = public as $$
declare sp real[];
begin
  if new.x is null or new.y is null then sp := public.auto_spot(); new.x := sp[1]; new.y := sp[2]; end if;
  return new;
end $$;
drop trigger if exists ideas_autoplace on public.ideas;
create trigger ideas_autoplace before insert or update on public.ideas for each row execute function public.ideas_autoplace();

do $$
declare r record;
begin
  for r in select id from public.ideas where x is null or y is null order by created_at loop
    update public.ideas set x = null where id = r.id;  -- 트리거가 자리를 채움
  end loop;
end $$;

create or replace function public.tree_ornaments()
returns table (id uuid, x real, y real, color int, nick text, mine boolean)
language sql stable security definer set search_path = public as $$
  select i.id, i.x, i.y, i.color, coalesce(p.nick, ''), i.user_id = auth.uid()
  from ideas i left join profiles p on p.id = i.user_id
  where i.x is not null and auth.uid() is not null
  order by i.created_at
$$;

-- 카드 목록: 익명 카드는 보낸 사람을 숨긴다
drop function if exists public.card_list();
create or replace function public.card_list()
returns table (id uuid, to_name text, body text, gift int, from_name text, from_avatar int, mine boolean, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.to_name, c.body, c.gift,
         case when c.anonymous then '익명' else coalesce(nullif(p.nick, ''), '익명') end,
         p.avatar,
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

-- 운영진용 회원 명부 (실명, 닉네임, 캐릭터, 가입 시각, 아이디어·트리·선물·Q&A 수)
create or replace function public.admin_members()
returns table (real_name text, nick text, avatar int, staff boolean, joined_at timestamptz, ideas int, placed int, cards int, qna int)
language sql stable security definer set search_path = public as $$
  select p.real_name, p.nick, p.avatar, exists (select 1 from admins a where a.user_id = p.id), p.created_at,
         (select count(*) from ideas i where i.user_id = p.id)::int,
         (select count(*) from ideas i where i.user_id = p.id and i.x is not null)::int,
         (select count(*) from cards c where c.user_id = p.id)::int,
         ((select count(*) from qna q where q.user_id = p.id) + (select count(*) from qna_answers qa where qa.user_id = p.id))::int
  from profiles p
  where is_admin()
  order by p.created_at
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

-- 내 비밀번호 바꾸기 (사이트 MY 메뉴에서 호출: 현재 비밀번호 확인 후 변경)
create or replace function public.change_password(p_old text, p_new text) returns text
language plpgsql security definer set search_path = public, auth, extensions as $$
declare cur text;
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  if char_length(coalesce(p_new, '')) < 6 then raise exception 'too_short'; end if;
  select encrypted_password into cur from auth.users where id = auth.uid();
  if cur is null or crypt(p_old, cur) <> cur then raise exception 'wrong_password'; end if;
  update auth.users set encrypted_password = crypt(p_new, gen_salt('bf')), updated_at = now() where id = auth.uid();
  return 'ok';
end $$;
revoke all on function public.change_password(text, text) from public, anon;
grant execute on function public.change_password(text, text) to authenticated;

-- 실시간 갱신: 아이디어·선물·Q&A·자료가 바뀌면 신호를 남겨, 열려 있는 모든 화면이 바로 새로 불러오게 한다
-- (신호에는 '무엇이 바뀌었는지' 종류만 담기고 내용은 담기지 않음)
create table if not exists public.activity (
  id bigint generated always as identity primary key,
  kind text not null,
  at timestamptz not null default now()
);
alter table public.activity enable row level security;
drop policy if exists "activity read" on public.activity;
create policy "activity read" on public.activity for select to anon, authenticated using (true);

create or replace function public.bump_activity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into activity (kind) values (tg_table_name);
  delete from activity where at < now() - interval '1 hour';
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['ideas', 'cards', 'qna', 'qna_answers', 'refs', 'config'] loop
    execute format('drop trigger if exists bump_%1$s on public.%1$s', t);
    execute format('create trigger bump_%1$s after insert or update or delete on public.%1$s for each statement execute function public.bump_activity()', t);
  end loop;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'activity') then
    alter publication supabase_realtime add table public.activity;
  end if;
end $$;

-- 6. 투표 ------------------------------------------------------------------
-- 익명 투표: 1인 2표, 서로 다른 아이디어에, 내 아이디어에는 투표 불가.
-- 누가 누구에게 투표했는지는 화면 어디에도(운영진에게도) 보이지 않고, 득표수만 집계된다.
alter table public.config add column if not exists vote_start timestamptz;
alter table public.config add column if not exists vote_end timestamptz;
alter table public.config add column if not exists vote_visible boolean not null default false;
alter table public.config add column if not exists vote_results boolean not null default false;

create table if not exists public.votes (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  idea_id uuid not null references public.ideas on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, idea_id)
);
alter table public.votes enable row level security;
-- 직접 읽기·쓰기 정책 없음: 아래 함수로만 다룬다

create or replace function public.vote_state() returns text
language sql stable security definer set search_path = public as $$
  select case
    when not c.vote_visible then 'hidden'
    when c.vote_start is null or now() < c.vote_start then 'soon'
    when c.vote_end is null or now() < c.vote_end then 'open'
    else 'closed' end
  from config c where c.id = 1
$$;

-- 투표 대상 목록 (투표가 열린 뒤부터, 운영진은 언제나)
create or replace function public.vote_ideas()
returns table (id uuid, title text, body text, links jsonb, files jsonb, nick text, avatar int, mine boolean, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select i.id, i.title, i.body, i.links, i.files, coalesce(p.nick, ''), p.avatar, i.user_id = auth.uid(), i.created_at
  from ideas i left join profiles p on p.id = i.user_id
  where auth.uid() is not null and (is_admin() or vote_state() in ('open', 'closed'))
  order by i.created_at
$$;

-- 티저용: 아이디어를 낸 사람들의 캐릭터 번호만 (이름·제목 없음, 순서 섞음)
create or replace function public.vote_cast() returns setof int
language sql stable security definer set search_path = public as $$
  select a from (select distinct p.avatar as a from ideas i join profiles p on p.id = i.user_id where p.avatar is not null) t
  where auth.uid() is not null and (is_admin() or vote_state() <> 'hidden')
  order by random()
$$;

create or replace function public.my_votes() returns setof uuid
language sql stable security definer set search_path = public as $$
  select idea_id from votes where user_id = auth.uid()
$$;

create or replace function public.cast_vote(p_idea uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  if vote_state() <> 'open' then raise exception 'vote_closed'; end if;
  if exists (select 1 from ideas where id = p_idea and user_id = auth.uid()) then raise exception 'own_idea'; end if;
  if not exists (select 1 from ideas where id = p_idea) then raise exception 'no_idea'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  select count(*) into n from votes where user_id = auth.uid();
  if exists (select 1 from votes where user_id = auth.uid() and idea_id = p_idea) then return 2 - n; end if;
  if n >= 2 then raise exception 'no_votes_left'; end if;
  insert into votes (user_id, idea_id) values (auth.uid(), p_idea);
  return 1 - n;
end $$;

create or replace function public.cancel_vote(p_idea uuid) returns int
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_logged_in'; end if;
  if vote_state() <> 'open' then raise exception 'vote_closed'; end if;
  delete from votes where user_id = auth.uid() and idea_id = p_idea;
  return 2 - (select count(*) from votes where user_id = auth.uid());
end $$;

-- 결과: 운영진은 언제나, 다른 사람은 투표가 끝나고 운영진이 결과를 공개한 뒤에만
create or replace function public.vote_results()
returns table (id uuid, title text, nick text, avatar int, votes int, rnk int, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select i.id, i.title, coalesce(p.nick, ''), p.avatar, count(v.idea_id)::int,
         (rank() over (order by count(v.idea_id) desc))::int, i.created_at
  from ideas i left join profiles p on p.id = i.user_id left join votes v on v.idea_id = i.id
  where auth.uid() is not null
    and (is_admin() or (vote_state() = 'closed' and (select vote_results from config where id = 1)))
  group by i.id, p.nick, p.avatar
  order by 5 desc, i.created_at
$$;

-- 참여 인원 (몇 명이 투표했는지, 누가인지는 아님)
create or replace function public.vote_turnout() returns table (voters int, ballots int, members int)
language sql stable security definer set search_path = public as $$
  select (select count(distinct user_id) from votes)::int, (select count(*) from votes)::int, (select count(*) from profiles)::int
  where is_admin()
$$;

-- 운영진용: 누가 투표했는지(몇 개 썼는지)만. 누구에게 투표했는지는 내보내지 않는다.
create or replace function public.admin_voters()
returns table (real_name text, nick text, avatar int, used int)
language sql stable security definer set search_path = public as $$
  select p.real_name, p.nick, p.avatar, (select count(*) from votes v where v.user_id = p.id)::int
  from profiles p
  where is_admin()
  order by p.created_at
$$;
revoke all on function public.admin_voters() from public, anon;
grant execute on function public.admin_voters() to authenticated;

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
