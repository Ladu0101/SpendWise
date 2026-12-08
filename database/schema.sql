create table if not exists public.user_finance_data (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null default '{"transactions":[],"budgets":[],"goals":[],"settings":{"currency":"KES","language":"en"}}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_finance_data enable row level security;

create policy "Users can read their own finance data"
  on public.user_finance_data
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert their own finance data"
  on public.user_finance_data
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their own finance data"
  on public.user_finance_data
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete their own finance data"
  on public.user_finance_data
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);
