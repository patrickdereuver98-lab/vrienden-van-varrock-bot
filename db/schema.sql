-- =====================================================================
-- Vrienden van Varrock (VvV) Discord-bot — Supabase/PostgreSQL schema
-- Idempotent: kan veilig opnieuw worden uitgevoerd.
-- Alle tabellen hebben RLS aan zonder policies: alleen de service-role
-- (de bot zelf) mag lezen/schrijven. Een later dashboard krijgt eigen policies.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Rank-ladder (configureerbaar)
-- ---------------------------------------------------------------------
create table if not exists public.rank_tiers (
    name             text primary key,
    sort_order       int  not null,
    min_days         int,                       -- dagen in clan nodig om deze rank te bereiken (null = niet tijd-gebaseerd)
    is_auto          boolean not null default false, -- true = onderdeel van de automatische tijd-ladder
    is_endpoint      boolean not null default false, -- true = eind-/speciale rank, nooit automatisch aanpassen
    discord_role_id  text,                      -- Discord-rol die bij deze rank hoort (optioneel)
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now()
);

insert into public.rank_tiers (name, sort_order, min_days, is_auto, is_endpoint) values
    ('Protector',      10,    0, true,  false),
    ('Bulwark',        20,   30, true,  false),
    ('Justiciar',      30,   90, true,  false),
    ('Sentry',         40,  180, true,  false),
    ('Guardian',       50,  270, true,  false),
    ('Warden',         60,  365, true,  false),
    ('Vanguard',       70,  730, true,  false),
    ('Templar',        80, 1095, true,  true),
    ('Max Rank',      100, null, false, true),
    ('Nurse',         110, null, false, true),
    ('Gamer',         120, null, false, true),
    ('Berserker',     130, null, false, true),
    ('Gnome child',   140, null, false, true),
    ('Legend',        150, null, false, true),
    ('Lieutenant',    160, null, false, true),
    ('Captain',       170, null, false, true),
    ('General',       180, null, false, true),
    ('Deputy owner',  190, null, false, true),
    ('Owner',         200, null, false, true)
on conflict (name) do nothing;

-- ---------------------------------------------------------------------
-- Leden (één rij per Discord-persoon / clanlid)
-- ---------------------------------------------------------------------
create table if not exists public.members (
    id                              uuid primary key default gen_random_uuid(),
    discord_id                      text unique,       -- null = nog niet gekoppeld
    discord_name                    text,
    status                          text not null default 'actief'
                                    check (status in ('actief', 'koppeling_nodig', 'verlaten')),
    current_rank                    text references public.rank_tiers(name) on update cascade,
    joined_clan_at                  date,              -- null = onbekend
    manual_override                 boolean not null default false,
    skip_auto_rank_until_eligible   boolean not null default false,
    notes                           text,
    ehb                             numeric,
    source                          text not null default 'bot', -- 'excel', 'wom', 'bot'
    created_at                      timestamptz not null default now(),
    updated_at                      timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- RSN-accounts per lid (standaard 1, schema staat meerdere toe)
-- ---------------------------------------------------------------------
create table if not exists public.member_accounts (
    id               uuid primary key default gen_random_uuid(),
    member_id        uuid not null references public.members(id) on delete cascade,
    rsn              text not null,                    -- originele weergavenaam
    rsn_normalized   text not null unique,             -- lower(trim(rsn)), spaties/underscores genormaliseerd
    wom_player_id    bigint unique,
    is_primary       boolean not null default true,
    baseline_done    boolean not null default false,   -- true = bestaande 99's/max zijn vastgelegd zonder melding
    created_at       timestamptz not null default now(),
    updated_at       timestamptz not null default now()
);
create unique index if not exists member_accounts_een_primair_per_lid
    on public.member_accounts (member_id) where is_primary;
create index if not exists member_accounts_member_idx on public.member_accounts (member_id);

-- ---------------------------------------------------------------------
-- Rank-historie
-- ---------------------------------------------------------------------
create table if not exists public.rank_history (
    id           bigint generated always as identity primary key,
    member_id    uuid not null references public.members(id) on delete cascade,
    from_rank    text,
    to_rank      text not null,
    source       text not null,        -- 'auto', 'staff', 'import'
    changed_at   timestamptz not null default now()
);
create index if not exists rank_history_member_idx on public.rank_history (member_id, changed_at desc);

-- ---------------------------------------------------------------------
-- Laatst bekende skill-levels per account (voor 99/Max-detectie)
-- ---------------------------------------------------------------------
create table if not exists public.skill_levels (
    account_id   uuid not null references public.member_accounts(id) on delete cascade,
    skill        text not null,
    level        int  not null,
    experience   bigint not null default 0,
    updated_at   timestamptz not null default now(),
    primary key (account_id, skill)
);

-- ---------------------------------------------------------------------
-- Idempotente meldingen-log (99, max, rank-up, event-meldingen)
-- ---------------------------------------------------------------------
create table if not exists public.announcements_log (
    id            bigint generated always as identity primary key,
    kind          text not null,       -- 'rank_up', 'level_99', 'max', 'event_aankondiging', 'event_herinnering_start', ...
    dedupe_key    text not null unique,
    member_id     uuid references public.members(id) on delete set null,
    event_id      uuid,
    payload       jsonb not null default '{}'::jsonb,
    channel_id    text,
    message_id    text,
    posted        boolean not null default false,  -- false = baseline (bewust niet gepost)
    created_at    timestamptz not null default now()
);
create index if not exists announcements_log_kind_idx on public.announcements_log (kind, created_at desc);

-- ---------------------------------------------------------------------
-- Events (BOTW / SOTW)
-- ---------------------------------------------------------------------
create table if not exists public.events (
    id                    uuid primary key default gen_random_uuid(),
    type                  text not null check (type in ('BOTW', 'SOTW')),
    title                 text not null,
    metric                text not null,        -- WOM-metric, bv. 'zulrah' of 'woodcutting'
    starts_at             timestamptz not null,
    ends_at               timestamptz not null,
    status                text not null default 'gepland'
                          check (status in ('gepland', 'actief', 'afgelopen', 'geannuleerd')),
    discord_event_id      text,
    announce_message_id   text,
    created_by            text,                 -- Discord-ID van staff
    final_standings       jsonb,
    created_at            timestamptz not null default now(),
    updated_at            timestamptz not null default now(),
    constraint events_eind_na_start check (ends_at > starts_at)
);
create index if not exists events_status_idx on public.events (status, starts_at);

do $$ begin
    alter table public.announcements_log
        add constraint announcements_log_event_fk
        foreign key (event_id) references public.events(id) on delete cascade;
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- Bot-instellingen (key/value)
-- ---------------------------------------------------------------------
create table if not exists public.bot_settings (
    key          text primary key,
    value        jsonb not null,
    updated_at   timestamptz not null default now()
);

insert into public.bot_settings (key, value) values
    ('test_mode',                  'true'::jsonb),
    ('wom_group_id',               '24359'::jsonb),
    ('timezone',                   '"Europe/Amsterdam"'::jsonb),
    ('daily_update_time',          '"10:00"'::jsonb),
    ('reminder_minutes',           '60'::jsonb),
    ('sync_interval_minutes',      '60'::jsonb),
    ('rank_check_interval_minutes','360'::jsonb),
    ('channel_gz',                 'null'::jsonb),
    ('channel_events',             'null'::jsonb),
    ('channel_ranks',              'null'::jsonb),
    ('channel_bot_logs',           'null'::jsonb),
    ('channel_test',               'null'::jsonb),
    ('staff_role_id',              'null'::jsonb),
    ('last_wom_sync',              'null'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- Sync-runs (voor /status en debugging)
-- ---------------------------------------------------------------------
create table if not exists public.sync_runs (
    id            bigint generated always as identity primary key,
    kind          text not null,       -- 'wom_members', 'wom_levels', 'ranks', 'excel_import'
    started_at    timestamptz not null default now(),
    finished_at   timestamptz,
    status        text not null default 'bezig' check (status in ('bezig', 'ok', 'fout')),
    details       jsonb not null default '{}'::jsonb
);

-- ---------------------------------------------------------------------
-- updated_at-trigger
-- ---------------------------------------------------------------------
create or replace function public.zet_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
    new.updated_at := now();
    return new;
end $$;

do $$
declare t text;
begin
    foreach t in array array['rank_tiers','members','member_accounts','events','bot_settings'] loop
        execute format('create or replace trigger %I_updated_at before update on public.%I
                        for each row execute function public.zet_updated_at()', t, t);
    end loop;
end $$;

-- ---------------------------------------------------------------------
-- RLS: aan op alles, geen policies => alleen service-role heeft toegang
-- ---------------------------------------------------------------------
alter table public.rank_tiers         enable row level security;
alter table public.members            enable row level security;
alter table public.member_accounts    enable row level security;
alter table public.rank_history       enable row level security;
alter table public.skill_levels       enable row level security;
alter table public.announcements_log  enable row level security;
alter table public.events             enable row level security;
alter table public.bot_settings       enable row level security;
alter table public.sync_runs          enable row level security;

-- =====================================================================
-- Uitbreiding: teksten, winnaars, logboek, feature-schakelaars, dashboard
-- =====================================================================

-- Bewerkbare standaardteksten (welkom, regels, felicitaties). De bot valt
-- terug op de ingebouwde tekst als een rij ontbreekt of leeg is.
create table if not exists public.bot_texts (
    key          text primary key,
    inhoud       text not null,
    updated_by   text,
    updated_at   timestamptz not null default now()
);

-- Winnaars (podium) per afgelopen event, voor /leaderboard en het dashboard.
create table if not exists public.event_winners (
    event_id         uuid not null references public.events(id) on delete cascade,
    positie          int  not null check (positie >= 1),
    rsn              text not null,
    rsn_normalized   text not null,
    gained           bigint not null,
    created_at       timestamptz not null default now(),
    primary key (event_id, rsn_normalized)
);
create index if not exists event_winners_rsn_idx on public.event_winners (rsn_normalized);

-- Logboek van bot en dashboard.
create table if not exists public.bot_log (
    id          bigint generated always as identity primary key,
    niveau      text not null default 'info' check (niveau in ('info', 'waarschuwing', 'fout')),
    bron        text not null default 'bot' check (bron in ('bot', 'dashboard')),
    bericht     text not null,
    created_at  timestamptz not null default now()
);
create index if not exists bot_log_created_idx on public.bot_log (created_at desc);

-- Events: herkomst + status 'annuleren' (dashboard vraagt, bot voert uit).
alter table public.events add column if not exists bron text not null default 'discord';
alter table public.events drop constraint if exists events_status_check;
alter table public.events add constraint events_status_check
    check (status in ('gepland', 'actief', 'afgelopen', 'annuleren', 'geannuleerd'));

insert into public.bot_settings (key, value) values
    ('channel_welkom',          'null'::jsonb),
    ('feature_welkom',          'true'::jsonb),
    ('feature_felicitaties',    'true'::jsonb),
    ('feature_rankups',         'true'::jsonb),
    ('feature_events',          'true'::jsonb),
    ('feature_ai_teksten',      'true'::jsonb)
on conflict (key) do nothing;

do $$ begin
    execute 'create or replace trigger bot_texts_updated_at before update on public.bot_texts
             for each row execute function public.zet_updated_at()';
end $$;

alter table public.bot_texts      enable row level security;
alter table public.event_winners  enable row level security;
alter table public.bot_log        enable row level security;

-- ---------------------------------------------------------------------
-- Dashboard-koppeling: takenwachtrij en hartslag
-- ---------------------------------------------------------------------
-- Takenwachtrij: het dashboard zet een opdracht klaar, de bot voert hem uit.
create table if not exists public.bot_opdrachten (
    id                 bigint generated always as identity primary key,
    soort              text not null check (soort in ('wom_sync', 'rankcheck', 'commands_sync', 'test_bericht')),
    status             text not null default 'wachtend' check (status in ('wachtend', 'bezig', 'klaar', 'fout')),
    aangevraagd_door   text,
    resultaat          text,
    created_at         timestamptz not null default now(),
    gestart_op         timestamptz,
    klaar_op           timestamptz
);
create index if not exists bot_opdrachten_status_idx on public.bot_opdrachten (status, created_at);

-- Hartslag van de bot (één rij), voor de pagina Verbindingen in het dashboard.
create table if not exists public.bot_status (
    id              int primary key default 1 check (id = 1),
    laatst_gezien   timestamptz not null default now(),
    gestart_op      timestamptz,
    latency_ms      int,
    guild_naam      text,
    gemini_actief   boolean,
    wom_api_key     boolean,
    aantal_commands int
);

-- Opdrachten met extra gegevens (bv. event_bericht: {"event_id": ..., "wens": ...}).
alter table public.bot_opdrachten add column if not exists payload jsonb not null default '{}'::jsonb;
alter table public.bot_opdrachten drop constraint if exists bot_opdrachten_soort_check;
alter table public.bot_opdrachten add constraint bot_opdrachten_soort_check
    check (soort in ('wom_sync', 'rankcheck', 'commands_sync', 'test_bericht', 'event_bericht'));

alter table public.bot_opdrachten enable row level security;
alter table public.bot_status     enable row level security;

-- ---------------------------------------------------------------------
-- Dashboardaccounts met goedkeuring
-- ---------------------------------------------------------------------
-- Dashboardaccounts: iedereen kan zich aanmelden met gebruikersnaam + wachtwoord,
-- een admin keurt de aanvraag goed. Het Auth-account (auth.users) heeft een intern
-- e-mailadres; deze tabel bepaalt wie toegang heeft en met welke rol.
create table if not exists public.dashboard_gebruikers (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  gebruikersnaam  text not null unique check (gebruikersnaam ~ '^[a-z0-9_.-]{2,32}$'),
  methode         text not null default 'wachtwoord' check (methode in ('wachtwoord', 'discord')),
  discord_id      text,
  status          text not null default 'wachtend' check (status in ('wachtend', 'goedgekeurd', 'geweigerd')),
  rol             text not null default 'beheerder' check (rol in ('beheerder', 'admin')),
  aangevraagd_op  timestamptz not null default now(),
  beoordeeld_door text,
  beoordeeld_op   timestamptz
);
create index if not exists dashboard_gebruikers_status_idx on public.dashboard_gebruikers (status);
alter table public.dashboard_gebruikers enable row level security;
-- Bestaande databases: van gebruikersnaam-only naar ook Discord-login.
alter table public.dashboard_gebruikers drop constraint if exists dashboard_gebruikers_gebruikersnaam_check;
alter table public.dashboard_gebruikers add constraint dashboard_gebruikers_gebruikersnaam_check check (gebruikersnaam ~ '^[a-z0-9_.-]{2,32}$');
alter table public.dashboard_gebruikers add column if not exists methode text not null default 'wachtwoord' check (methode in ('wachtwoord', 'discord'));
alter table public.dashboard_gebruikers add column if not exists discord_id text;
