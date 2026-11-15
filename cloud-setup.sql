-- 같이가계부 V4 Shared · Supabase setup
-- 1) Supabase Dashboard > SQL Editor 에 이 파일 전체를 붙여넣고 실행
-- 2) Authentication > Sign In / Providers > Anonymous Sign-Ins 활성화

create extension if not exists pgcrypto;

create table if not exists public.ledgers (
  id uuid primary key default gen_random_uuid(),
  invite_code text not null unique,
  owner_id uuid not null references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  revision bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.ledger_members (
  ledger_id uuid not null references public.ledgers(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null,
  role text not null default 'member' check (role in ('owner','member')),
  joined_at timestamptz not null default now(),
  primary key (ledger_id, user_id)
);

create index if not exists ledger_members_user_idx on public.ledger_members(user_id);
create index if not exists ledgers_updated_idx on public.ledgers(updated_at desc);

alter table public.ledgers enable row level security;
alter table public.ledger_members enable row level security;

-- 멤버인 가계부만 읽기/수정 가능
create or replace function public.is_ledger_member(p_ledger_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.ledger_members m
    where m.ledger_id = p_ledger_id
      and m.user_id = (select auth.uid())
  );
$$;

revoke all on function public.is_ledger_member(uuid) from public, anon;
grant execute on function public.is_ledger_member(uuid) to authenticated;

-- 기존 정책 재실행 가능하도록 정리
drop policy if exists "members can read ledgers" on public.ledgers;
drop policy if exists "members can update ledgers" on public.ledgers;
drop policy if exists "owners can delete ledgers" on public.ledgers;
drop policy if exists "members can read memberships" on public.ledger_members;
drop policy if exists "members can update own membership" on public.ledger_members;

create policy "members can read ledgers"
on public.ledgers for select
to authenticated
using (public.is_ledger_member(id));

create policy "members can update ledgers"
on public.ledgers for update
to authenticated
using (public.is_ledger_member(id))
with check (public.is_ledger_member(id));

create policy "owners can delete ledgers"
on public.ledgers for delete
to authenticated
using ((select auth.uid()) = owner_id);

create policy "members can read memberships"
on public.ledger_members for select
to authenticated
using (public.is_ledger_member(ledger_id));

create policy "members can update own membership"
on public.ledger_members for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

-- 8자리 초대코드 생성
create or replace function public.make_invite_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_code text;
begin
  loop
    v_code := upper(substr(encode(public.gen_random_bytes(6), 'hex'), 1, 8));
    exit when not exists (select 1 from public.ledgers where invite_code = v_code);
  end loop;
  return v_code;
end;
$$;

-- 가계부 생성: row + owner membership 을 한 번에 생성
create or replace function public.create_shared_ledger(p_data jsonb, p_display_name text)
returns table(ledger_id uuid, invite_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_id uuid := gen_random_uuid();
  v_code text := public.make_invite_code();
  v_data jsonb;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if nullif(trim(p_display_name),'') is null then raise exception 'Display name required'; end if;

  v_data := coalesce(p_data, '{}'::jsonb) || jsonb_build_object('id', v_id::text, 'version', 4);

  insert into public.ledgers(id, invite_code, owner_id, data)
  values(v_id, v_code, v_user, v_data);

  insert into public.ledger_members(ledger_id, user_id, display_name, role)
  values(v_id, v_user, trim(p_display_name), 'owner');

  return query select v_id, v_code;
end;
$$;

-- 초대코드로 가입. 가계부 내용은 반환하지 않고 membership 만 추가.
create or replace function public.join_shared_ledger(p_invite_code text, p_display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_ledger uuid;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if nullif(trim(p_display_name),'') is null then raise exception 'Display name required'; end if;

  select l.id into v_ledger
  from public.ledgers l
  where upper(l.invite_code) = upper(trim(p_invite_code));

  if v_ledger is null then raise exception 'Invalid invite code'; end if;

  insert into public.ledger_members(ledger_id, user_id, display_name, role)
  values(v_ledger, v_user, trim(p_display_name), 'member')
  on conflict (ledger_id, user_id)
  do update set display_name = excluded.display_name;

  return v_ledger;
end;
$$;

revoke all on function public.create_shared_ledger(jsonb,text) from public, anon;
revoke all on function public.join_shared_ledger(text,text) from public, anon;
grant execute on function public.create_shared_ledger(jsonb,text) to authenticated;
grant execute on function public.join_shared_ledger(text,text) to authenticated;

-- Realtime Postgres Changes 사용
-- 이미 publication 에 들어가 있으면 duplicate_object가 날 수 있어서 안전하게 처리
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.ledgers;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
