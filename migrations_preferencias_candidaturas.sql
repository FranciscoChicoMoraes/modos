-- O que o app ainda guardava só no navegador passa a viver no Supabase.
-- Rodar no SQL Editor do Supabase (Dashboard > SQL Editor > New query).

-- 1. Preferências: o perfil do feed, a empresa escolhida e as categorias.
--    É um guarda-tudo de chave e valor, para não criar uma tabela por campo.
create table if not exists public.preferencias (
  chave text primary key,
  valor jsonb not null,
  atualizado_em timestamptz not null default now()
);

alter table public.preferencias enable row level security;

-- 2. Candidaturas: antes ficavam no navegador do próprio candidato, ou seja,
--    nunca chegavam até você. Agora chegam.
create table if not exists public.candidaturas (
  id uuid primary key,
  vaga_id text,
  nome text not null,
  email text not null,
  telefone text,
  whatsapp text,
  empresa text,
  respostas jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now()
);

create index if not exists candidaturas_criado_em_idx
  on public.candidaturas (criado_em desc);

alter table public.candidaturas enable row level security;
