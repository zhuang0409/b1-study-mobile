-- Private learner archive. Access goes through the Edge Function using its service role.
create table if not exists public.learner_state (
  owner text primary key not null,
  revision bigint not null default 0,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.learner_state enable row level security;
-- No policies: anon/authenticated clients cannot read learner data directly.
-- Newer Supabase projects do not grant table privileges by default; the Edge Function needs these.
grant select, insert, update, delete on public.learner_state to service_role;
