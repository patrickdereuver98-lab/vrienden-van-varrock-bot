-- Alleen voor tests: wat Supabase zelf al heeft, zodat db/schema.sql op een kale Postgres draait.
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create table auth.users (id uuid primary key);
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean);
