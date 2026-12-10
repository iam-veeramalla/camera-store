-- Local stand-in for what Amplify Gen 3 provides in the cloud: the `auth` schema,
-- a user table, auth.uid(), a session table, and the anon/authenticated roles.
-- With these in place the project's own migrations/*.sql apply here unchanged,
-- so the schema and RLS policies you demo locally are the ones that deploy.

create schema if not exists auth;

create table auth."user" (
  id            text primary key,
  email         text not null unique,
  name          text not null default '',
  password_hash text not null,
  created_at    timestamptz not null default now()
);

create table auth.session (
  token      text primary key,
  user_id    text not null references auth."user"(id) on delete cascade,
  expires_at timestamptz not null
);

create index session_user_idx on auth.session (user_id);

-- The signed-in user's id for the current transaction. Express sets
-- request.jwt.claim.sub per request, mirroring the claim Amplify's Data API sets.
create function auth.uid() returns text
  language sql stable
  set search_path = ''
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '') $$;

-- The two roles every policy in migrations/ is written against.
create role anon nologin;
create role authenticated nologin;

-- The login role Express connects as; it switches to anon or authenticated per
-- request and owns nothing, so row level security always applies to it.
create role app login password 'app_local_password' noinherit;
grant anon, authenticated to app;

grant usage on schema public to anon, authenticated;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

-- Express plays the part of Amplify's auth server here, so the login role needs the
-- auth tables directly. These grants are the local shim only: in the cloud the
-- managed auth service owns this schema and the app never touches it.
grant usage on schema auth to app;   -- `app` is NOINHERIT, so it needs this directly
grant select, insert, update, delete on auth."user" to app;
grant select, insert, delete on auth.session to app;
