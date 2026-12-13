create table if not exists public.app_documents (
  mode text not null check (mode in ('production', 'sandbox')),
  collection text not null,
  doc_id text not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (mode, collection, doc_id)
);

create index if not exists app_documents_mode_collection_idx
  on public.app_documents (mode, collection);

create index if not exists app_documents_data_gin_idx
  on public.app_documents using gin (data);

create or replace function public.touch_app_documents_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists touch_app_documents_updated_at on public.app_documents;

create trigger touch_app_documents_updated_at
before update on public.app_documents
for each row
execute function public.touch_app_documents_updated_at();

alter table public.app_documents enable row level security;

grant select, insert, update, delete on public.app_documents to service_role;
