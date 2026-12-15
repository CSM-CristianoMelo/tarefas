-- Tarefas: tabelas e regras do banco.
-- Fica no mesmo projeto Supabase do Caixa da Família, Marcenaria e Airbnb, com tabelas próprias (tar_*) e lista de acesso própria.
-- Cole tudo no SQL Editor do Supabase e clique em "Run". Pode rodar mais de uma vez.

create table if not exists public.tar_tarefas (
  id text primary key,
  descricao text,
  categoria text,          -- Casa, Golden Planejados, Airbnb… (lista editável em Ajustes)
  responsavel text,
  data_prevista date,
  status text,             -- A fazer, Em andamento, Aguardando, Concluída… (lista editável)
  obs text,
  concluida_em date,       -- preenchida quando a tarefa vai para o status de conclusão
  autor text,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now(),
  excluido boolean not null default false
);
create index if not exists tar_tarefas_atualizado_idx on public.tar_tarefas (atualizado_em);

create table if not exists public.tar_config (
  id text primary key,
  valor jsonb,
  atualizado_em timestamptz default now()
);

create table if not exists public.tar_equipe (
  email text primary key,
  admin boolean not null default false,
  adicionado_em timestamptz default now()
);

-- Quem é administrador do Caixa da Família, da Marcenaria ou do Airbnb começa como administrador das Tarefas.
do $$ begin
  if to_regclass('public.familia') is not null then
    insert into public.tar_equipe (email, admin) select lower(email), true from public.familia where admin on conflict (email) do nothing;
  end if;
  if to_regclass('public.marc_equipe') is not null then
    insert into public.tar_equipe (email, admin) select lower(email), true from public.marc_equipe where admin on conflict (email) do nothing;
  end if;
  if to_regclass('public.airbnb_equipe') is not null then
    insert into public.tar_equipe (email, admin) select lower(email), true from public.airbnb_equipe where admin on conflict (email) do nothing;
  end if;
end $$;

-- O horário de alteração é sempre o do servidor (a sincronização depende disso).
create or replace function public.tar_marca_atualizacao() returns trigger
language plpgsql set search_path = public as $$
begin
  new.atualizado_em := clock_timestamp();
  return new;
end $$;

do $$ declare t text; begin
  foreach t in array array['tar_tarefas','tar_config'] loop
    execute format('drop trigger if exists %I on public.%I', t||'_atualizado', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.tar_marca_atualizacao()', t||'_atualizado', t);
  end loop;
end $$;

create or replace function public.eh_tarefas() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tar_equipe where email = lower(auth.jwt() ->> 'email'));
$$;
create or replace function public.eh_tar_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tar_equipe where email = lower(auth.jwt() ->> 'email') and admin);
$$;
revoke execute on function public.eh_tarefas(), public.eh_tar_admin() from public, anon;
grant execute on function public.eh_tarefas(), public.eh_tar_admin() to authenticated;

-- Só e-mails da lista das Tarefas veem e gravam.
do $$ declare t text; begin
  foreach t in array array['tar_tarefas','tar_config'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t||'_equipe', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.eh_tarefas()) with check (public.eh_tarefas())', t||'_equipe', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

alter table public.tar_equipe enable row level security;
drop policy if exists tar_equipe_ver on public.tar_equipe;
create policy tar_equipe_ver on public.tar_equipe for select to authenticated using (public.eh_tarefas());
drop policy if exists tar_equipe_incluir on public.tar_equipe;
create policy tar_equipe_incluir on public.tar_equipe for insert to authenticated with check (public.eh_tar_admin());
drop policy if exists tar_equipe_alterar on public.tar_equipe;
create policy tar_equipe_alterar on public.tar_equipe for update to authenticated using (public.eh_tar_admin()) with check (public.eh_tar_admin());
drop policy if exists tar_equipe_remover on public.tar_equipe;
create policy tar_equipe_remover on public.tar_equipe for delete to authenticated using (public.eh_tar_admin() and email <> lower(auth.jwt() ->> 'email'));

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.tar_equipe to authenticated;
