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
    ('reminder_minutes',           '60'::jsonb),
    ('sync_interval_minutes',      '1440'::jsonb),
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

-- Grenzen voor Gemini (0 = geen grens); de bot houdt `ai_gebruik` zelf bij.
insert into public.bot_settings (key, value) values
    ('ai_max_per_dag',          '18'::jsonb),
    ('ai_max_per_minuut',       '4'::jsonb),
    ('bingo_max_per_dag',       '30'::jsonb)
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
    soort              text not null, -- toegestane waarden: zie de check onderaan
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
-- Ingepland bericht: de bot voert de opdracht pas vanaf dit moment uit (leeg = meteen).
alter table public.bot_opdrachten add column if not exists uitvoeren_vanaf timestamptz;

alter table public.bot_opdrachten enable row level security;
alter table public.bot_status     enable row level security;

-- Welke Discord-app en server(s): voor de knop 'Bot toevoegen' in het dashboard.
alter table public.bot_status add column if not exists application_id text;
alter table public.bot_status add column if not exists guild_id       text;
alter table public.bot_status add column if not exists servers        jsonb;

-- ---------------------------------------------------------------------
-- Dashboardaccounts met goedkeuring
-- ---------------------------------------------------------------------
-- Dashboardaccounts: inloggen kan alleen met Discord; een admin keurt de aanvraag goed. Deze tabel
-- bepaalt wie toegang heeft en met welke rol. methode 'wachtwoord' is alleen nog geschiedenis.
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
-- Eigenaar: alleen die ziet en wijzigt de AI-instellingen. Zet je alleen hier in de database,
-- nooit via het dashboard (admins kunnen een eigenaar ook niet aanpassen).
alter table public.dashboard_gebruikers add column if not exists eigenaar boolean not null default false;

-- ---------------------------------------------------------------------
-- Berichttemplates en polls
-- ---------------------------------------------------------------------
-- Berichttemplates en polls: het dashboard bewaart templates met [Variabelen] en
-- emoji-reacties; de bot plaatst het bericht, zet de reacties klaar en telt stemmen.
create table if not exists public.bericht_templates (
  id          uuid primary key default gen_random_uuid(),
  naam        text not null unique check (length(naam) between 1 and 60),
  soort       text not null default 'bericht' check (soort in ('poll', 'bericht')),
  inhoud      text not null check (length(inhoud) between 1 and 2000),
  reacties    text[] not null default '{}' check (cardinality(reacties) <= 20),
  volgorde    int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.verzonden_berichten (
  id           uuid primary key default gen_random_uuid(),
  template_id  uuid references public.bericht_templates (id) on delete set null,
  titel        text not null,
  soort        text not null default 'bericht' check (soort in ('poll', 'bericht')),
  kanaal       text not null default 'events',
  inhoud       text not null check (length(inhoud) between 1 and 2000),
  reacties     text[] not null default '{}' check (cardinality(reacties) <= 20),
  channel_id   text,
  message_id   text,
  stemmen      jsonb,
  geteld_op    timestamptz,
  door         text,
  created_at   timestamptz not null default now()
);
create index if not exists verzonden_berichten_created_idx on public.verzonden_berichten (created_at desc);

alter table public.bericht_templates   enable row level security;
alter table public.verzonden_berichten enable row level security;


-- Standaardtemplates (van Patrick, 18-12-2026). Bestaan ze al, dan blijven ze ongemoeid.
insert into public.bericht_templates (naam, soort, volgorde, reacties, inhoud) values
('Stempoll skilling-event', 'poll', 1,
 array['<:wintertodt:1340317720406655037>', '<:tempoross:1340317675506761788>', '<:gotr:1284890661874569336>',
       '<:zalcano:1340318113887158272>', '⚔️', '🏰', '<:Thieving_icon:1084307298140291163>',
       '<:Prayer_icon:1084306353612402778>'],
$t$Hoi Vrienden <:VVV:1081190829416263740>

Het is weer tijd voor een gezamenlijk (skillig) event! Ook deze keer bepalen jullie wat we gaan doen. Breng je stem uit door onder dit bericht te reageren met het bijbehorende icoontje.

🗓 **Wanneer?**
- [Dag] + [Tijd]
- We verzamelen in [World]
- Locatie: [Verzamelplek]

**Skilling bosses**
<:wintertodt:1340317720406655037> Wintertodt
<:tempoross:1340317675506761788> Tempoross
<:gotr:1284890661874569336> Guardians of the Rift
<:zalcano:1340318113887158272> Zalcano

**Minigames & Activiteiten**
⚔️ Barbarian Assault
🏰 Castle Wars
<:Thieving_icon:1084307298140291163> Rogue's chest (wilderness)
<:Prayer_icon:1084306353612402778> Prayer (wilderness)

🗒 **Aanvullende informatie**

De activiteit met de meeste stemmen wordt gekozen voor het event.

Tot dan! <:OSRSwave:1084568006912385185>$t$),
('Uitslag en aanmelden', 'bericht', 2, array['✅'],
$t$Hoi Vrienden <:VVV:1081190829416263740>

De stemmen zijn geteld, en deze keer gaan we naar...... [BOSS]!

🗓 **Wanneer?**
- [Dag] + [Tijd]
- We verzamelen in [World]
- Locatie: [Verzamelplek]

⚔️ **Requirements**
- [Gear]
- [Quest]
- [Ervaring]

<:coins:432849793014824970> **Loot**
[Loot: FFA, split of aangepast]

Ben jij erbij? Reageer dan met een ✅ onder dit bericht.

Tot dan! <:OSRSwave:1084568006912385185>$t$),
('Stempoll PvM-event', 'poll', 3,
 array['<:callistocub:1284909235355783228>', '<:vetionjr:1284908273467920426>', '<:venenatis:1340319709945532419>',
       '<:scorpia:1340320016922579025>', '<:nightmare:1340318755275931679>', '<:nex:925471543746781282>',
       '<:hueycoatl:1340328130744811636>', '<:corp:1340318794803052575>', '<:saradomin:597873908800290826>',
       '<:scurrius:1340336669345190000>', '<:dks:1340317819048562789>', '<:kbd:1340318162583031809>',
       '<:ToB:1212790554673291364>', '<:Olm:1212790322942443540>', '<:ToA:1212790707870507099>',
       '<:tfa:1567544853494112456>'],
$t$Hoi Vrienden <:VVV:1081190829416263740>

Het is weer tijd voor een PvM-event! Ook deze keer bepalen jullie naar welke boss we gaan. Stem hieronder door te reageren met het bijbehorende icoontje.

🗓 **Wanneer?**
- [Dag] + [Tijd]
- We verzamelen in [World]
- Locatie: [Verzamelplek]

<:steelsword:1579541157707387013> **Wat willen jullie doen?**

<:callistocub:1284909235355783228> Callisto
<:vetionjr:1284908273467920426> Vet'ion
<:venenatis:1340319709945532419> Venenatis
<:scorpia:1340320016922579025> Scorpia
<:nightmare:1340318755275931679> Nightmare
<:nex:925471543746781282> Nex
<:hueycoatl:1340328130744811636> Hueycoatl
<:corp:1340318794803052575> Corporeal Beast
<:saradomin:597873908800290826> Godwars
<:scurrius:1340336669345190000> Scurrius
<:dks:1340317819048562789> DKS
<:kbd:1340318162583031809> KBD
<:ToB:1212790554673291364> ToB
<:Olm:1212790322942443540> CoX
<:ToA:1212790707870507099> ToA
<:tfa:1567544853494112456> TFA

De boss met de meeste stemmen wordt gekozen voor het event.

Tot snel! <:OSRSwave:1084568006912385185>$t$)
on conflict (naam) do nothing;

-- Rank-ups afvinken (in-game toegekend): vanuit het dashboard of met ✅ in Discord.
alter table public.announcements_log add column if not exists afgevinkt_op   timestamptz;
alter table public.announcements_log add column if not exists afgevinkt_door text;

-- ---------------------------------------------------------------------
-- PvM-bingo
-- ---------------------------------------------------------------------
-- Een bingo heeft een vierkante kaart met drops en één of meer teams. Leden plaatsen een
-- screenshot in #bingo; de bot laat Gemini de drop herkennen en de bingo-engine beslist:
-- automatisch afvinken, twijfel (staff beoordeelt in het dashboard) of afgekeurd.
create table if not exists public.bingos (
  id           uuid primary key default gen_random_uuid(),
  titel        text not null check (length(titel) between 1 and 80),
  grootte      int not null default 5 check (grootte between 3 and 7),
  status       text not null default 'concept' check (status in ('concept', 'actief', 'afgelopen')),
  automatisch  boolean not null default true,         -- mag de AI zelf afvinken bij hoge zekerheid?
  drempel      numeric not null default 0.8 check (drempel between 0 and 1),
  door         text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
-- Er loopt hooguit één bingo tegelijk (screenshots in #bingo horen dan altijd daarbij).
create unique index if not exists bingos_een_actief on public.bingos ((true)) where status = 'actief';

create table if not exists public.bingo_vakjes (
  id        uuid primary key default gen_random_uuid(),
  bingo_id  uuid not null references public.bingos (id) on delete cascade,
  positie   int not null check (positie between 0 and 48),
  naam      text not null check (length(naam) between 1 and 80),
  aliassen  text[] not null default '{}',
  unique (bingo_id, positie)
);

create table if not exists public.bingo_teams (
  id        uuid primary key default gen_random_uuid(),
  bingo_id  uuid not null references public.bingos (id) on delete cascade,
  naam      text not null check (length(naam) between 1 and 40),
  rol_id    text,                                  -- optioneel: Discord-rol van het team
  leden     text[] not null default '{}',          -- Discord-ID's (via /bingo team)
  unique (bingo_id, naam)
);

create table if not exists public.bingo_inzendingen (
  id              uuid primary key default gen_random_uuid(),
  bingo_id        uuid not null references public.bingos (id) on delete cascade,
  team_id         uuid references public.bingo_teams (id) on delete set null,
  vakje_id        uuid references public.bingo_vakjes (id) on delete set null,
  status          text not null default 'nieuw' check (status in ('nieuw', 'goedgekeurd', 'twijfel', 'afgekeurd')),
  bron            text not null default 'discord' check (bron in ('discord', 'handmatig')),
  discord_id      text,
  naam            text,                            -- weergavenaam van de indiener
  hash            text,                            -- sha256 van de screenshot (dubbele inzendingen)
  bestand         text,                            -- pad in storage-bucket 'bingo'
  channel_id      text,
  message_id      text,
  ai              jsonb,                           -- wat Gemini zag (vakje, item, zekerheid, uitleg)
  reden           text,
  beoordeeld_door text,
  beoordeeld_op   timestamptz,
  created_at      timestamptz not null default now(),
  unique (bingo_id, hash)
);
create index if not exists bingo_inzendingen_bingo_idx on public.bingo_inzendingen (bingo_id, status);

alter table public.bingos            enable row level security;
alter table public.bingo_vakjes      enable row level security;
alter table public.bingo_teams       enable row level security;
alter table public.bingo_inzendingen enable row level security;

-- Privé-bucket voor screenshots (Discord-links verlopen); het dashboard maakt tijdelijke links.
insert into storage.buckets (id, name, public) values ('bingo', 'bingo', false) on conflict (id) do nothing;

-- Tegels met een eis: aantal (3x), een-van (/), allemaal (+) en sets (;). Zie bingo_engine.Eis:
-- {"aantal": 3, "sets": [[[{"naam": "Black mask", "aliassen": []}]]]}. Null = alleen de naam telt.
alter table public.bingo_vakjes add column if not exists eis jsonb;
-- Welk item een inzending bewijst en hoeveel (null-item = de hele tegel in één keer, door staff).
alter table public.bingo_inzendingen add column if not exists item text;
alter table public.bingo_inzendingen add column if not exists aantal int not null default 1;
alter table public.bingo_inzendingen drop constraint if exists bingo_inzendingen_aantal_check;
alter table public.bingo_inzendingen add constraint bingo_inzendingen_aantal_check check (aantal between 1 and 1000);
-- Geüpload kaartplaatje (pad in bucket 'bingo'); de bot tekent de voortgang eroverheen.
alter table public.bingos add column if not exists achtergrond text;
alter table public.bingos add column if not exists achtergrond_kop boolean not null default false;
-- Voorstel voor de tegels dat Gemini uit het kaartplaatje las (opdracht bingo_lezen).
alter table public.bingos add column if not exists voorstel text;


-- Itemlijst van de OSRS Wiki voor de zoekbalk in de bingo-editor (cache: weinig wiki-verzoeken).
-- bron 'ge' = uit de prijzen-mapping (alle verhandelbare items), 'drop' = uit een droptabel
-- (ook niet-verhandelbare uniques en pets). icoon = bestandsnaam op de wiki.
create table if not exists public.osrs_items (
  naam          text primary key check (length(naam) between 1 and 80),
  item_id       int,
  icoon         text,
  members       boolean,
  bron          text not null default 'ge' check (bron in ('ge', 'drop')),
  bijgewerkt_op timestamptz not null default now()
);
-- Opgehaalde droptabellen per wikipagina (boss), een week geldig.
create table if not exists public.osrs_droptabellen (
  pagina       text primary key,
  drops        jsonb not null default '[]'::jsonb,
  opgehaald_op timestamptz not null default now()
);
alter table public.osrs_items        enable row level security;
alter table public.osrs_droptabellen enable row level security;

-- Speelsterkte per actief lid voor de teamindeling van de bingo (dashboard rekent combat en niveau uit).
-- security_invoker: de RLS van de onderliggende tabellen geldt, dus alleen de service-role leest dit.
-- Eigen niveau voor de bingo-teamindeling, als staff het beter weet dan de berekening.
alter table public.members add column if not exists niveau_override text;
alter table public.members drop constraint if exists members_niveau_override_check;
alter table public.members add constraint members_niveau_override_check
  check (niveau_override is null or niveau_override in ('beginner', 'midgame', 'endgame'));

create or replace view public.lid_stats with (security_invoker = true) as
select m.id as member_id,
       m.discord_id,
       coalesce(a.rsn, m.discord_name) as naam,
       m.discord_name,
       m.ehb,
       sum(s.level)::int as totaal,
       max(s.level) filter (where s.skill = 'attack')    as attack,
       max(s.level) filter (where s.skill = 'strength')  as strength,
       max(s.level) filter (where s.skill = 'defence')   as defence,
       max(s.level) filter (where s.skill = 'hitpoints') as hitpoints,
       max(s.level) filter (where s.skill = 'ranged')    as ranged,
       max(s.level) filter (where s.skill = 'magic')     as magic,
       max(s.level) filter (where s.skill = 'prayer')    as prayer,
       a.wom_player_id,
       m.niveau_override
from public.members m
left join public.member_accounts a on a.member_id = m.id and a.is_primary
left join public.skill_levels s on s.account_id = a.id
where m.status = 'actief'
group by m.id, a.rsn, a.wom_player_id;

-- Actuele WOM-waarden voor de teamindeling (ehb, ehp en boss-KC van de bosses op de kaart).
-- Het dashboard haalt per metric één groepsranglijst op en bewaart die hier een paar uur.
create table if not exists public.wom_hiscores (
  metric        text not null,
  wom_player_id bigint not null,
  waarde        numeric not null default 0,
  opgehaald_op  timestamptz not null default now(),
  primary key (metric, wom_player_id)
);
alter table public.wom_hiscores enable row level security;

-- ==============================================================

-- ---------------------------------------------------------------------
-- Stemevents: opties om uit te kiezen
-- ---------------------------------------------------------------------
-- Staff kiest in het dashboard welke opties (bosses, skills, minigames, eigen activiteiten)
-- in een stembericht komen; het bericht wordt daaruit opgebouwd. Elke optie hoort bij een
-- groep (vrij te kiezen) en heeft een emoji (eigen server-emoji of gewone emoji). Met een
-- WOM-metric kan de winnaar meteen als event worden gepland.
create table if not exists public.stem_opties (
  id         uuid primary key default gen_random_uuid(),
  groep      text not null check (length(groep) between 1 and 60),
  naam       text not null check (length(naam) between 1 and 80),
  emoji      text not null check (length(emoji) between 1 and 80),
  metric     text,
  volgorde   int not null default 0,
  created_at timestamptz not null default now(),
  unique (groep, naam)
);
alter table public.stem_opties enable row level security;

-- De gekozen opties van een geplaatst stembericht (emoji, naam, groep, metric), voor de uitslag.
alter table public.verzonden_berichten add column if not exists opties jsonb;
alter table public.verzonden_berichten add column if not exists event_start timestamptz;
alter table public.verzonden_berichten add column if not exists uitslag_op timestamptz;
-- Stemming door staff afgesloten in het dashboard (telt niet meer als lopend; Discord verandert niet).
alter table public.verzonden_berichten add column if not exists afgesloten_op timestamptz;


-- Startlijst uit Patricks voorbeeldberichten (18-12-2026). Bestaat een optie al, dan blijft hij ongemoeid.
insert into public.stem_opties (groep, naam, emoji, metric, volgorde) values
('Skilling bosses', 'Wintertodt', '<:wintertodt:1340317720406655037>', 'wintertodt', 10),
('Skilling bosses', 'Tempoross', '<:tempoross:1340317675506761788>', 'tempoross', 11),
('Skilling bosses', 'Guardians of the Rift', '<:gotr:1284890661874569336>', null, 12),
('Skilling bosses', 'Zalcano', '<:zalcano:1340318113887158272>', 'zalcano', 13),
('Minigames & Activiteiten', 'Barbarian Assault', '⚔️', null, 20),
('Minigames & Activiteiten', 'Castle Wars', '🏰', null, 21),
('Minigames & Activiteiten', 'Rogue''s chest (wilderness)', '<:Thieving_icon:1084307298140291163>', 'thieving', 22),
('Minigames & Activiteiten', 'Prayer (wilderness)', '<:Prayer_icon:1084306353612402778>', 'prayer', 23),
('PvM-bosses', 'Callisto', '<:callistocub:1284909235355783228>', 'callisto', 30),
('PvM-bosses', 'Vet''ion', '<:vetionjr:1284908273467920426>', 'vetion', 31),
('PvM-bosses', 'Venenatis', '<:venenatis:1340319709945532419>', 'venenatis', 32),
('PvM-bosses', 'Scorpia', '<:scorpia:1340320016922579025>', 'scorpia', 33),
('PvM-bosses', 'Nightmare', '<:nightmare:1340318755275931679>', 'nightmare', 34),
('PvM-bosses', 'Nex', '<:nex:925471543746781282>', 'nex', 35),
('PvM-bosses', 'Hueycoatl', '<:hueycoatl:1340328130744811636>', 'the_hueycoatl', 36),
('PvM-bosses', 'Corporeal Beast', '<:corp:1340318794803052575>', 'corporeal_beast', 37),
('PvM-bosses', 'Godwars', '<:saradomin:597873908800290826>', null, 38),
('PvM-bosses', 'Scurrius', '<:scurrius:1340336669345190000>', 'scurrius', 39),
('PvM-bosses', 'DKS', '<:dks:1340317819048562789>', null, 40),
('PvM-bosses', 'KBD', '<:kbd:1340318162583031809>', 'king_black_dragon', 41),
('Raids', 'ToB', '<:ToB:1212790554673291364>', 'theatre_of_blood', 50),
('Raids', 'CoX', '<:Olm:1212790322942443540>', 'chambers_of_xeric', 51),
('Raids', 'ToA', '<:ToA:1212790707870507099>', 'tombs_of_amascut', 52),
('PvM-bosses', 'TFA', '<:tfa:1567544853494112456>', null, 42)
on conflict (groep, naam) do nothing;

-- ---------------------------------------------------------------------
-- Logboek: wie deed wat (dashboard-auditlog)
-- ---------------------------------------------------------------------
-- `door` = wie het deed of vroeg (leeg = de bot zelf), `actie` = korte code (bv. 'lid.bijwerken'),
-- `details` = wat er veranderde (oud → nieuw). Oude regels hebben alleen `bericht`.
alter table public.bot_log add column if not exists door text;
alter table public.bot_log add column if not exists actie text;
alter table public.bot_log add column if not exists details jsonb;
create index if not exists bot_log_door_idx on public.bot_log (door, created_at desc);
create index if not exists bot_log_fouten_idx on public.bot_log (bron, niveau, created_at desc);

-- ---------------------------------------------------------------------
-- RSN-geschiedenis: naamswijzigingen per lid
-- ---------------------------------------------------------------------
-- De WOM-sync ziet een nieuwe naam bij hetzelfde speler-ID ('sync'); daarnaast leest de bot de
-- goedgekeurde naamswijzigingen van de WOM-groep ('wom', met `wom_id`). `sleutel` voorkomt dat
-- dezelfde wijziging dubbel in de lijst komt (per lid: `member_id:oud>nieuw`, genormaliseerd).
create table if not exists public.rsn_historie (
  id            bigint generated always as identity primary key,
  member_id     uuid not null references public.members(id) on delete cascade,
  account_id    uuid references public.member_accounts(id) on delete set null,
  oude_rsn      text not null,
  nieuwe_rsn    text not null,
  bron          text not null default 'sync' check (bron in ('sync', 'wom', 'staff')),
  wom_id        bigint,
  sleutel       text not null unique,
  gewijzigd_op  timestamptz not null default now(),
  created_at    timestamptz not null default now()
);
create index if not exists rsn_historie_lid_idx on public.rsn_historie (member_id, gewijzigd_op desc);
create index if not exists rsn_historie_tijd_idx on public.rsn_historie (gewijzigd_op desc);
-- Eén ontdubbelsleutel (`sleutel`); `wom_id` is alleen informatie.
alter table public.rsn_historie drop constraint if exists rsn_historie_wom_id_key;
alter table public.rsn_historie enable row level security;

-- ---------------------------------------------------------------------
-- Status van de koppelingen en lopende storingen
-- ---------------------------------------------------------------------
-- De bot controleert elke 10 minuten WOM, Supabase, Gemini en het dashboard. Bij een storing
-- komt er één bericht in #bot-logs (`bericht_id`); is het opgelost, dan bewerkt de bot dat bericht.
create table if not exists public.koppeling_status (
  koppeling             text primary key,
  staat                 text not null default 'onbekend' check (staat in ('ok', 'storing', 'onbekend')),
  detail                text,
  sinds                 timestamptz not null default now(),
  laatst_gecontroleerd  timestamptz not null default now(),
  fouten_op_rij         int not null default 0,
  storing_sinds         timestamptz,
  hersteld_op           timestamptz,
  kanaal_id             text,
  bericht_id            text
);
alter table public.koppeling_status enable row level security;

-- Oude regels: "… (door naam)" en "(gevraagd door naam)" omzetten naar de kolom `door`.
update public.bot_log
   set door = substring(bericht from '\(door ([^)]+)\)$'),
       bericht = regexp_replace(bericht, ' \(door [^)]+\)$', '')
 where door is null and bron = 'dashboard' and bericht ~ '\(door [^)]+\)$';
update public.bot_log
   set door = substring(bericht from '\(gevraagd door ([^)]+)\)'),
       bericht = regexp_replace(bericht, ' \(gevraagd door [^)]+\)', '')
 where door is null and bron = 'bot' and bericht ~ '\(gevraagd door [^)]+\)';

-- Bingo: live scorebord (één Discord-bericht dat de bot bewerkt) en geschiedenis.
-- `uitslag` is de bevroren eindstand die de bot vastlegt zodra een bingo is afgelopen.
alter table public.bingos add column if not exists stand_kanaal_id text;
alter table public.bingos add column if not exists stand_bericht_id text;
alter table public.bingos add column if not exists gestart_op timestamptz;
alter table public.bingos add column if not exists geeindigd_op timestamptz;
alter table public.bingos add column if not exists uitslag jsonb;

-- ---------------------------------------------------------------------
-- Bijwerken naar wat de live database al had (events: prijzen, live stand; voorstellen)
-- ---------------------------------------------------------------------
alter table public.events add column if not exists prijzen jsonb not null default '[]'::jsonb;
-- XP- of KC-doel (leeg = wie het meeste haalt wint; anders krijgt iedereen die het haalt de eerste prijs).
alter table public.events add column if not exists doel bigint;
-- Aantal winnaars bij een doel (leeg = iedereen die het haalt); de hoogste scores winnen.
alter table public.events add column if not exists doel_winnaars int;
alter table public.events add column if not exists live_stand jsonb;
alter table public.events add column if not exists stand_bijgewerkt_op timestamptz;
alter table public.events add column if not exists stand_kanaal_id text;
alter table public.events add column if not exists stand_bericht_id text;
alter table public.event_winners add column if not exists prijs text;
alter table public.event_winners add column if not exists prijs_uitgekeerd boolean not null default false;

create table if not exists public.event_concepten (
  id              uuid primary key default gen_random_uuid(),
  type            text not null,
  metric          text not null,
  title           text not null,
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  prijzen         jsonb not null default '[]'::jsonb,
  reden           text,
  status          text not null default 'open',
  event_id        uuid,
  beoordeeld_door text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index if not exists event_concepten_een_open on public.event_concepten (type) where status = 'open';
alter table public.event_concepten enable row level security;

-- ---------------------------------------------------------------------
-- Drop-events (bv. het Barrows-event): screenshots inleveren binnen een tijdvak.
-- Zie src/services/drop_event_engine.py. type 'DROP'; metric mag leeg zijn.
-- ---------------------------------------------------------------------
alter table public.events drop constraint if exists events_type_check;
alter table public.events add constraint events_type_check check (type in ('BOTW', 'SOTW', 'LOS', 'DROP'));
alter table public.events add column if not exists wachtwoord text;
alter table public.events add column if not exists inlever_kanaal_id text;
-- items, pot_gp, hoofdprijs_gp, afronding_gp, drempel, automatisch, tijd_controleren, marge_minuten …
alter table public.events add column if not exists regels jsonb;
-- {"start": "...", "eisen": "..."} met placeholders {start} {einde} {pot} {hoofdprijs} {wachtwoord} {kanaal}
alter table public.events add column if not exists teksten jsonb;
-- Bevroren eindstand met verdeling, hoofdprijs en de gebruikte GE-waarden.
alter table public.events add column if not exists uitslag jsonb;
-- GE-waarden (itemnaam in kleine letters → gp), één keer opgehaald bij de start.
alter table public.events add column if not exists item_waarden jsonb;

create table if not exists public.event_inzendingen (
  id              uuid primary key default gen_random_uuid(),
  event_id        uuid not null references public.events (id) on delete cascade,
  status          text not null default 'nieuw' check (status in ('nieuw', 'goedgekeurd', 'twijfel', 'afgekeurd')),
  bron            text not null default 'discord' check (bron in ('discord', 'handmatig')),
  discord_id      text,
  member_id       uuid references public.members (id) on delete set null,
  naam            text,                            -- weergavenaam van de indiener in Discord
  rsn             text,                            -- RSN die op de screenshot staat (of door staff gezet)
  items           jsonb not null default '[]'::jsonb,  -- [{"naam": "Dharok's helm", "aantal": 1}]
  screenshot_tijd timestamptz,                     -- tijd op de screenshot (UTC)
  hash            text,                            -- sha256 van de screenshot (dubbele inzendingen)
  bestand         text,                            -- pad in storage-bucket 'bingo' (events/<event_id>/...)
  channel_id      text,
  message_id      text,
  ai              jsonb,                           -- wat Gemini las
  controles       jsonb,                           -- [{"naam", "uitkomst", "tekst"}]
  reden           text,
  beoordeeld_door text,
  beoordeeld_op   timestamptz,
  gemeld          boolean not null default true,   -- false = staff besliste, bot moet de reactie in Discord nog aanpassen
  created_at      timestamptz not null default now(),
  unique (event_id, hash)
);
create index if not exists event_inzendingen_event_idx on public.event_inzendingen (event_id, status);
alter table public.event_inzendingen enable row level security;

create table if not exists public.event_templates (
  id                uuid primary key default gen_random_uuid(),
  naam              text not null unique check (length(naam) between 1 and 60),
  titel             text not null check (length(titel) between 1 and 90),
  teksten           jsonb not null default '{}'::jsonb,
  regels            jsonb not null default '{}'::jsonb,
  start_tijd        text,                          -- 'UU:MM' Nederlandse tijd
  eind_tijd         text,
  inlever_kanaal_id text,
  wachtwoord        text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
alter table public.event_templates enable row level security;

insert into public.event_templates (naam, titel, teksten, regels, start_tijd, eind_tijd, inlever_kanaal_id, wachtwoord)
values ('Barrows-event', 'Barrows-event', jsonb_build_object(
  'start', E'Hallo Vrienden<:VVV:1081190829416263740>\n\nHet is tijd voor het Barrows event.\n\nDit is hoe het werkt:\nVan **{start} tot {einde}** hebben jullie de tijd om Barrows te grinden. Het doel is om zoveel mogelijk unique Barrows items te pakken.\n\nPak je een item?\nDan kan je deze in {kanaal} inleveren\nLet erop dat het aan alle eisen moet voldoen!\n\nPlug-in: ''Clan Events''\nWachtwoord: **{wachtwoord}**\n\nDe prijzenpot voor dit event is **{pot} gp**. Deze pot wordt verdeeld onder het aantal barrows items dat binnen dit uur is gepakt.\n\nVoorbeeld:\nPietje: 2 items\nHenkie: 3 items\nRickert: 1 item\nDan krijgt Rickert 3.3m (1/6), Pietje 6.6m (2/6) en Henkie 10m (3/6).\n\nDaarnaast is er een hoofdprijs van {hoofdprijs} voor de speler die de meeste items heeft gehaald. Wanneer hier een gelijkspel is gaat de prijs naar de speler waarvan de totale waarde van de Barrow''s items het LAAGSTE is.\n\nSucces!',
  'eisen', E'Hier kunnen jullie je Barrows drops inleveren\n\nEisen van je screenshot:\n- Gebruik de ''Clan Events'' Plug-in (mobile users mogen de in-game chat gebruiken)\n- Je RSN\n- De datum+tijd\n- Het event wachtwoord\n- De Barrows drop in de chest óf clan chat.\nLet op! Wanneer je een drop pakt die al in je collection log staat, komt deze waarschijnlijk niet in de clanchat te staan. Zorg dus dat je op tijd je screenshot maakt (damage pakken naast te chest zorgt ervoor dat de chest interface zichzelf sluit). Dit kan worden geautomatiseerd met de ''screenshot'' plug-in\n\nHet eventwachtwoord is: **{wachtwoord}**'
), jsonb_build_object(
  'items', jsonb_build_array(
    'Ahrim''s hood', 'Ahrim''s robetop', 'Ahrim''s robeskirt', 'Ahrim''s staff',
    'Dharok''s helm', 'Dharok''s platebody', 'Dharok''s platelegs', 'Dharok''s greataxe',
    'Guthan''s helm', 'Guthan''s platebody', 'Guthan''s chainskirt', 'Guthan''s warspear',
    'Karil''s coif', 'Karil''s leathertop', 'Karil''s leatherskirt', 'Karil''s crossbow',
    'Torag''s helm', 'Torag''s platebody', 'Torag''s platelegs', 'Torag''s hammers',
    'Verac''s helm', 'Verac''s brassard', 'Verac''s plateskirt', 'Verac''s flail'),
  'pot_gp', 20000000, 'hoofdprijs_gp', 5000000, 'afronding_gp', 10000, 'drempel', 0.8,
  'automatisch', true, 'tijd_controleren', true, 'screenshot_tijdzone', 'UTC', 'marge_minuten', 15
), '20:30', '21:30', '1583126568002265212', 'Broederliefde')
on conflict (naam) do nothing;
-- Indexen voor drop-events: hergebruikte screenshots over events heen, de nakijkteller en ledenkoppeling.
create index if not exists event_inzendingen_hash_idx on public.event_inzendingen (hash);
create index if not exists event_inzendingen_twijfel_idx on public.event_inzendingen (event_id) where status = 'twijfel';
create index if not exists event_inzendingen_member_idx on public.event_inzendingen (member_id) where member_id is not null;

-- ---------------------------------------------------------------------
-- AI-concepten en AI-voorbeelden ("trainen" met eigen templates)
-- ---------------------------------------------------------------------
-- Een AI-bericht dat staff eerst ziet en kan aanpassen. Verloop:
-- schrijven (bot vraagt Gemini) → klaar (staff past aan) → plaatsen (opdracht staat klaar)
-- → geplaatst; of weggegooid. Lukt plaatsen niet, dan terug naar klaar met een fout.
create table if not exists public.ai_concepten (
  id              uuid primary key default gen_random_uuid(),
  soort           text not null default 'event_bericht' check (soort in ('event_bericht')),
  event_id        uuid references public.events (id) on delete cascade,
  wens            text check (length(wens) <= 300),
  ai_tekst        text,                 -- wat Gemini schreef (blijft bewaard om correcties te zien)
  tekst           text check (length(tekst) <= 1900),  -- wat staff plaatst
  status          text not null default 'schrijven'
                  check (status in ('schrijven', 'klaar', 'plaatsen', 'geplaatst', 'weggegooid')),
  fout            text,
  aangevraagd_door text,
  geplaatst_door  text,
  bericht_id      text,
  created_at      timestamptz not null default now(),
  bijgewerkt_op   timestamptz not null default now()
);
create index if not exists ai_concepten_event_idx on public.ai_concepten (event_id, created_at desc);
-- Eén lopend concept per event (twee klikken tegelijk geven geen twee Gemini-aanroepen).
create unique index if not exists ai_concepten_lopend_uq on public.ai_concepten (event_id)
  where status in ('schrijven', 'klaar', 'plaatsen');
alter table public.ai_concepten enable row level security;

-- Losse berichten en polls die Gemini schrijft (Berichten > Bericht maken): geen event, wel de
-- ingevulde gegevens (soort event, opties, tijden, wens). Versturen gaat via verzonden_berichten.
alter table public.ai_concepten drop constraint if exists ai_concepten_soort_check;
alter table public.ai_concepten add constraint ai_concepten_soort_check check (soort in ('event_bericht', 'bericht'));
alter table public.ai_concepten add column if not exists invoer jsonb;

-- Voorbeelden en lessen die als few-shot in de Gemini-opdracht gaan (geen echte modeltraining).
-- soort = de AI-functie: tekstsoorten ('aankondiging', 'uitslag', '99', 'max', 'welkom',
-- 'herinnering_start', 'herinnering_einde') of herkenning ('bingo', 'drop_event').
-- event_type leeg = geldt voor elk type. oordeel alleen bij herkenning (goed/fout).
create table if not exists public.ai_voorbeelden (
  id          uuid primary key default gen_random_uuid(),
  soort       text not null check (soort in ('aankondiging', 'uitslag', '99', 'max', 'welkom',
                'herinnering_start', 'herinnering_einde', 'bingo', 'drop_event')),
  event_type  text check (event_type in ('BOTW', 'SOTW', 'LOS', 'DROP')),
  situatie    text check (length(situatie) <= 500),
  tekst       text not null check (length(tekst) between 1 and 1900),
  oordeel     text check (oordeel in ('goed', 'fout')),
  bron        text not null default 'handmatig' check (bron in ('handmatig', 'correctie', 'staff')),
  actief      boolean not null default true,
  door        text,
  created_at  timestamptz not null default now()
);
create index if not exists ai_voorbeelden_soort_idx on public.ai_voorbeelden (soort, created_at desc) where actief;
alter table public.ai_voorbeelden enable row level security;
-- Bestaande databases: ook voorbeelden bij losse events toestaan.
alter table public.ai_voorbeelden
  drop constraint if exists ai_voorbeelden_event_type_check,
  add constraint ai_voorbeelden_event_type_check check (event_type in ('BOTW', 'SOTW', 'LOS', 'DROP'));

-- ---------------------------------------------------------------------
-- Review 20-12: kanalen en rollen kiezen op naam, BOTW/SOTW bewerken
-- ---------------------------------------------------------------------
-- server_lijsten: dashboard vraagt de bot de kanalen en rollen opnieuw op te halen.
-- event_bijwerken: een bewerkt BOTW/SOTW ook in Discord bijwerken (aankondiging en agenda).
-- 'ai_concept' komt uit de AI-concepten (PR 38) en blijft erin staan.

-- ---------------------------------------------------------------------
-- Losse events (22-12): type LOS (zie events_type_check bij de drop-events), met een eigen naam. metric is leeg als er geen boss of skill bij hoort.
-- De voorstellen van de bot zijn vervallen; event_concepten blijft alleen staan als geschiedenis.
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- Nurses zijn alts: een nurse hangt aan het main-account van dezelfde speler
-- ---------------------------------------------------------------------
-- Elke nurse blijft een eigen lid (eigen RSN, rank en join-datum). Bij een vertrokken main (status verlaten)
-- blijft de koppeling staan; alleen als de rij echt wordt verwijderd, staat de nurse weer los.
alter table public.members add column if not exists main_member_id uuid;
alter table public.members drop constraint if exists members_main_member_fk;
alter table public.members add constraint members_main_member_fk
    foreign key (main_member_id) references public.members(id) on delete set null;
alter table public.members drop constraint if exists members_main_niet_zelf;
alter table public.members add constraint members_main_niet_zelf check (main_member_id <> id);
create index if not exists members_main_idx on public.members (main_member_id) where main_member_id is not null;

-- Maatje: een lid dat een nieuw lid de eerste weken op weg helpt. Alleen voor staff.
alter table public.members add column if not exists maatje_member_id uuid;
alter table public.members drop constraint if exists members_maatje_fk;
alter table public.members add constraint members_maatje_fk
    foreign key (maatje_member_id) references public.members(id) on delete set null;
alter table public.members drop constraint if exists members_maatje_niet_zelf;
alter table public.members add constraint members_maatje_niet_zelf check (maatje_member_id <> id);
create index if not exists members_maatje_idx on public.members (maatje_member_id) where maatje_member_id is not null;

-- ---------------------------------------------------------------------
-- Bingo 22-12: eigen Discord-kanalen per team
-- ---------------------------------------------------------------------
-- team_kanalen: maakt de bot bij de start per team een info-, inlever-, chat- en voicekanaal?
alter table public.bingos add column if not exists team_kanalen boolean not null default true;
-- Discord-ID's van die kanalen, zie src/services/bingo_kanalen.py. Leeg object = nog geen kanalen.
alter table public.bingo_teams add column if not exists kanalen jsonb not null default '{}'::jsonb;

-- De lijst met soorten opdrachten (bot_opdrachten_soort_check) staat onderaan, bij de clanpot.

-- ---------------------------------------------------------------------
-- Ranks uit WOM volgen (22-12)
-- ---------------------------------------------------------------------
-- Laatst geziene rank in de WOM-groep. Zo weet de bot of een rank in-game echt veranderde.
alter table public.member_accounts add column if not exists wom_rank text;

-- Geplande start (alleen informatie) en einde (de bot stopt de bingo dan zelf), plus prijzen per plek.
alter table public.bingos add column if not exists start_op            timestamptz;
alter table public.bingos add column if not exists eind_op             timestamptz;
alter table public.bingos add column if not exists prijzen             text[] not null default '{}';
alter table public.bingos add column if not exists prijzen_uitgekeerd  text[] not null default '{}';  -- teamnamen

-- Eigen aankondigingstekst uit het dashboard: de bot plaatst precies die tekst.
alter table public.events add column if not exists aankondiging text
  check (char_length(aankondiging) <= 1900);
alter table public.bingos add column if not exists aankondiging text
  check (char_length(aankondiging) <= 1900);

-- Discord-rechten die de bot mist, voor Bot > Status in het dashboard.
alter table public.bot_status add column if not exists ontbrekende_rechten text[] not null default '{}';

-- Drops via de Dink-plugin (proef, zie src/services/dink.py): apart te herkennen, want alleen staff keurt ze goed.
alter table public.event_inzendingen drop constraint if exists event_inzendingen_bron_check;
alter table public.event_inzendingen add constraint event_inzendingen_bron_check
    check (bron in ('discord', 'handmatig', 'dink'));

-- Eigen event dat elke week terugkomt (clanavond): na afloop zet de bot het volgende klaar. `herhaald_van` is uniek,
-- dus elk event krijgt hooguit één opvolger.
alter table public.events add column if not exists herhaal boolean not null default false;
alter table public.events add column if not exists herhaald_van uuid references public.events (id) on delete set null;
create unique index if not exists events_herhaald_van_idx on public.events (herhaald_van) where herhaald_van is not null;

-- Rol die bij de aankondiging van een event gepingd wordt (leeg = geen ping).
alter table public.events add column if not exists ping_rol_id text
  check (ping_rol_id ~ '^[0-9]{5,25}$');

-- ---------------------------------------------------------------------
-- Eigen events (23-12): waar we verzamelen en de knop "Ik doe mee"
-- ---------------------------------------------------------------------
alter table public.events add column if not exists locatie text
  check (char_length(locatie) <= 120);
-- Staat de knop "Ik doe mee" onder de aankondiging?
alter table public.events add column if not exists meedoen boolean not null default false;

create table if not exists public.event_deelnemers (
  event_id    uuid not null references public.events(id) on delete cascade,
  discord_id  text not null,
  naam        text not null,          -- weergavenaam in Discord op het moment van aanmelden
  created_at  timestamptz not null default now(),
  primary key (event_id, discord_id)
);
alter table public.event_deelnemers enable row level security;

-- ---------------------------------------------------------------------
-- Discord aan RSN koppelen met suggesties (23-12)
-- ---------------------------------------------------------------------
-- Wie er nu in de Discord-server zit (geen bots). De bot houdt dit bij; wie weggaat, verdwijnt.
create table if not exists public.discord_leden (
  discord_id    text primary key,
  naam          text not null,          -- gebruikersnaam
  weergavenaam  text not null,          -- bijnaam in de server
  server_sinds  timestamptz
);
alter table public.discord_leden enable row level security;

-- Suggesties die de bot uitrekent (services/koppel_match.py). Afgewezen paren blijven staan en komen niet terug.
create table if not exists public.koppel_voorstellen (
  member_id       uuid not null references public.members(id) on delete cascade,
  discord_id      text not null,
  score           integer not null default 0,
  reden           text not null default '',
  afgewezen_op    timestamptz,
  afgewezen_door  text,
  primary key (member_id, discord_id)
);
alter table public.koppel_voorstellen enable row level security;

-- Het ene bericht per nieuw clanlid; discord_id = wie er nu in dat bericht wordt voorgesteld.
create table if not exists public.koppel_meldingen (
  member_id   uuid primary key references public.members(id) on delete cascade,
  discord_id  text,
  kanaal_id   text,
  bericht_id  text unique,
  status      text not null default 'open' check (status in ('open', 'klaar')),
  created_at  timestamptz not null default now()
);
alter table public.koppel_meldingen enable row level security;

-- RSN die staff vast bij een Discord-lid zet terwijl die nog niet in de clan zit (vriend, of eerder in Discord).
-- Zodra Wise Old Man de RSN in de clan ziet, koppelt de bot en verdwijnt de rij.
create table if not exists public.koppel_vooraf (
  discord_id      text primary key,
  rsn             text not null,
  rsn_normalized  text not null unique,
  door            text,
  created_at      timestamptz not null default now()
);
alter table public.koppel_vooraf enable row level security;

-- ---------------------------------------------------------------------
-- Wheel of Pets (24-12): per categorie één pet op het wiel, screenshots inleveren, leaderboard.
-- Zie src/services/wiel_engine.py en src/cogs/wiel.py. Instellingen in bot_settings: 'wiel' en 'wiel_volgende'.
-- ---------------------------------------------------------------------
create table if not exists public.wiel_pets (
  naam        text primary key check (length(naam) between 1 and 60),
  categorie   text not null check (length(categorie) between 1 and 30),
  actief      boolean not null default true,     -- false = komt niet op het wiel
  created_at  timestamptz not null default now()
);
alter table public.wiel_pets enable row level security;

-- Elke keer dat er een pet op een wiel komt. De open ronde (geeindigd_op leeg) is wat er nu op staat.
create table if not exists public.wiel_rondes (
  id            uuid primary key default gen_random_uuid(),
  categorie     text not null,
  pet           text not null,
  aanleiding    text not null default 'staff' check (aanleiding in ('staff', 'gepland', 'gewonnen', 'gezet')),
  gestart_op    timestamptz not null default now(),
  geeindigd_op  timestamptz,
  gemeld        boolean not null default false,  -- true = het draaiende wiel staat in Discord
  winnaar_inzending uuid,
  intro         text,                            -- wie er won, boven het nieuwe wiel
  door          text
);
create unique index if not exists wiel_rondes_een_open on public.wiel_rondes (categorie) where geeindigd_op is null;
create index if not exists wiel_rondes_recent_idx on public.wiel_rondes (categorie, gestart_op desc);
alter table public.wiel_rondes enable row level security;

create table if not exists public.wiel_inzendingen (
  id              uuid primary key default gen_random_uuid(),
  ronde_id        uuid references public.wiel_rondes (id) on delete set null,
  status          text not null default 'nieuw' check (status in ('nieuw', 'goedgekeurd', 'twijfel', 'afgekeurd')),
  pet             text,
  discord_id      text,
  member_id       uuid references public.members (id) on delete set null,
  naam            text,
  rsn             text,
  hash            text,                          -- sha256: dezelfde screenshot telt één keer per lid
  bestand         text,                          -- pad in storage-bucket 'bingo' (wiel/...)
  channel_id      text,
  message_id      text,
  ai              jsonb,
  reden           text,
  beoordeeld_door text,
  beoordeeld_op   timestamptz,
  gewonnen_op     timestamptz,                   -- gezet door de bot: deze inzending telt als winst
  prijs           text,
  prijs_uitgekeerd boolean not null default false,
  gemeld          boolean not null default true,   -- false = staff besliste in het dashboard, reactie nog aanpassen
  created_at      timestamptz not null default now(),
  unique (discord_id, hash)
);
create index if not exists wiel_inzendingen_hash_idx on public.wiel_inzendingen (hash);
create index if not exists wiel_inzendingen_status_idx on public.wiel_inzendingen (status, created_at);
create index if not exists wiel_inzendingen_ronde_idx on public.wiel_inzendingen (ronde_id);
create index if not exists wiel_inzendingen_member_idx on public.wiel_inzendingen (member_id) where member_id is not null;
alter table public.wiel_inzendingen enable row level security;

-- De rank van de laatste winnaar (in-game icoon 'Bob'); net als Gamer en Legend nooit automatisch.
insert into public.rank_tiers (name, sort_order, min_days, is_auto, is_endpoint)
values ('Bob', 145, null, false, true)
on conflict (name) do nothing;

-- Een nieuwe pet op een wiel in één transactie: de oude ronde sluiten, de nieuwe openen en (bij een winst)
-- de inzending als gewonnen tellen. Een felicitatie die nog niet geplaatst was, gaat mee naar de nieuwe ronde.
create or replace function public.wiel_wissel(
  p_categorie text, p_pet text, p_aanleiding text, p_door text,
  p_gemeld boolean default false, p_intro text default null,
  p_winnaar uuid default null, p_prijs text default null
) returns void language plpgsql set search_path = public as $$
declare
  oud record;
  tekst text := p_intro;
begin
  select * into oud from wiel_rondes where categorie = p_categorie and geeindigd_op is null for update;
  if found then
    if not oud.gemeld and oud.intro is not null then
      tekst := concat_ws(E'\n', oud.intro, p_intro);
    end if;
    update wiel_rondes set geeindigd_op = now(), winnaar_inzending = coalesce(p_winnaar, winnaar_inzending)
      where id = oud.id;
  end if;
  insert into wiel_rondes (categorie, pet, aanleiding, door, gemeld, intro)
    values (p_categorie, p_pet, p_aanleiding, p_door, p_gemeld and tekst is null, tekst);
  if p_winnaar is not null then
    update wiel_inzendingen set gewonnen_op = now(), prijs = p_prijs where id = p_winnaar;
  end if;
end $$;
revoke execute on function public.wiel_wissel(text, text, text, text, boolean, text, uuid, text)
  from public, anon, authenticated;
grant execute on function public.wiel_wissel(text, text, text, text, boolean, text, uuid, text) to service_role;

-- Verzendlog: elk bericht en elke DM van de bot, zichtbaar onder Berichten > Verzendlog. De bot ruimt
-- regels ouder dan 90 dagen op.
create table if not exists public.bot_verzonden (
  id              bigint generated always as identity primary key,
  created_at      timestamptz not null default now(),
  soort           text not null check (soort in ('kanaal', 'dm')),
  message_id      text not null unique,
  kanaal_id       text not null,
  kanaal_naam     text,
  ontvanger_id    text,
  ontvanger_naam  text,
  tekst           text not null default '',
  bewerkt_op      timestamptz
);
create index if not exists bot_verzonden_soort_idx on public.bot_verzonden (soort, created_at desc);
alter table public.bot_verzonden enable row level security;

-- ---------------------------------------------------------------------
-- Clanpot (24-12): donaties uit #spaarpot en uitkeringen. De stand is de som van wat geteld is.
-- Zie src/services/clanpot_engine.py en src/cogs/clanpot.py.
-- ---------------------------------------------------------------------
create table if not exists public.clanpot_mutaties (
  id           uuid primary key default gen_random_uuid(),
  soort        text not null default 'donatie' check (soort in ('donatie', 'uitkering', 'correctie')),
  bedrag       bigint not null default 0,          -- met teken: uitkering is negatief
  status       text not null default 'geteld' check (status in ('nieuw', 'geteld', 'twijfel', 'genegeerd')),
  wie          text,                               -- gever of ontvanger
  houder       text,                               -- in wiens deel van de pot het zit; leeg = nog niet verdeeld
  reden        text,                               -- waarvoor, of waarom staff moet kijken
  door         text,                               -- 'AI' of wie het in het dashboard deed
  discord_id   text,
  channel_id   text,
  message_id   text,
  hash         text,                               -- sha256 van de screenshot
  bestand      text,                               -- pad in storage-bucket 'bingo' (clanpot/...)
  ai           jsonb,
  gemeld_op    timestamptz,                        -- uitkering: het bericht staat in Discord
  reactie_open boolean not null default false,     -- staff besliste in het dashboard, reactie nog aanpassen
  created_at   timestamptz not null default now(),
  unique (message_id, hash)
);
-- Prijs van een event die uit de pot is betaald ("event_id|rsn_normalized"): nooit twee keer dezelfde.
alter table public.clanpot_mutaties add column if not exists prijs text;
create unique index if not exists clanpot_prijs_idx on public.clanpot_mutaties (prijs)
  where prijs is not null and status <> 'genegeerd';
create index if not exists clanpot_status_idx on public.clanpot_mutaties (status, created_at desc);
create index if not exists clanpot_hash_idx on public.clanpot_mutaties (hash) where hash is not null;
alter table public.clanpot_mutaties enable row level security;

create or replace view public.clanpot_stand with (security_invoker = true) as
  select coalesce(sum(bedrag), 0)::bigint as stand from public.clanpot_mutaties where status = 'geteld';
revoke all on public.clanpot_stand from anon, authenticated;

-- De pot ligt verdeeld over meerdere leden: per houder zijn deel.
create or replace view public.clanpot_delen with (security_invoker = true) as
  select houder, sum(bedrag)::bigint as bedrag,
         coalesce(-sum(bedrag) filter (where soort = 'uitkering'), 0)::bigint as uitgekeerd
    from public.clanpot_mutaties where status = 'geteld' group by houder;
revoke all on public.clanpot_delen from anon, authenticated;

alter table public.bot_opdrachten drop constraint if exists bot_opdrachten_soort_check;
alter table public.bot_opdrachten add constraint bot_opdrachten_soort_check
    check (soort in ('wom_sync', 'rankcheck', 'commands_sync', 'test_bericht', 'event_bericht',
                     'bericht_sturen', 'stemmen_tellen', 'rol_sync', 'rank_vinken', 'bingo_kaart',
                     'bingo_lezen', 'stem_uitslag', 'ai_concept', 'server_lijsten', 'event_bijwerken',
                     'bingo_kanalen', 'voorbeelden_lezen', 'lid_dm', 'wiel_draai', 'wiel_zet',
                     'clanpot_bericht'));

-- Nooit twee clanpot-berichten tegelijk in de wachtrij (dubbel klikken, twee staffleden).
create unique index if not exists bot_opdrachten_een_clanpot on public.bot_opdrachten (soort)
  where soort = 'clanpot_bericht' and status in ('wachtend', 'bezig');

-- ---------------------------------------------------------------------
-- Ledenomgeving van vriendenvv.nl: de bot vult de toegangslijst, het dashboard (/api/leden) logt in.
-- Codes en sessies staan er alleen als SHA-256-hash in; Discord-tokens bewaren we niet.
-- ---------------------------------------------------------------------
create table if not exists public.leden_toegang (
  discord_id text primary key
);
-- Eén rij: wanneer de bot de lijst voor het laatst helemaal heeft nagelopen.
create table if not exists public.leden_toegang_stand (
  id            integer primary key default 1 check (id = 1),
  guild_id      text not null,
  bijgewerkt_op timestamptz not null
);
-- Kortlevend: eenmalige codes voor de website ('code') en gebruikte inlog-states ('state').
create table if not exists public.leden_inlog (
  hash        text primary key,
  soort       text not null check (soort in ('code', 'state')),
  discord_id  text,
  challenge   text,
  verloopt_op timestamptz not null
);
create table if not exists public.leden_sessies (
  hash        text primary key,
  discord_id  text not null,
  verloopt_op timestamptz not null,
  created_at  timestamptz not null default now()
);
create index if not exists leden_sessies_discord_idx on public.leden_sessies (discord_id);
alter table public.leden_toegang       enable row level security;
alter table public.leden_toegang_stand enable row level security;
alter table public.leden_inlog         enable row level security;
alter table public.leden_sessies       enable row level security;

-- ---------------------------------------------------------------------
-- Melding als de bot zelf wegvalt. De bot zet hier een Discord-webhook voor #bot-logs neer; de database kijkt elke
-- 5 minuten naar de hartslag en meldt het één keer per uitval. De bot vertelt zelf wanneer hij terug is.
-- ---------------------------------------------------------------------
create table if not exists public.bot_uitval (
  id         integer primary key default 1 check (id = 1),
  kanaal_id  text,
  webhook    text check (webhook like 'https://discord.com/api/webhooks/%'),
  fout       text,                -- waarom er geen webhook is (bv. een ontbrekend recht)
  gemeld_op  timestamptz,
  verzoek    bigint,              -- lopend verzoek bij pg_net, tot Discord antwoord gaf
  pogingen   integer not null default 0
);
alter table public.bot_uitval enable row level security;

create or replace function public.meld_bot_uitval(p_na interval default interval '10 minutes')
returns boolean language plpgsql set search_path = '' as $$
declare
  v_gezien timestamptz;
  v_rij    public.bot_uitval;
  v_status integer;
begin
  select laatst_gezien into v_gezien from public.bot_status where id = 1;
  if v_gezien is null then return false; end if;
  if v_gezien >= now() - p_na then
    update public.bot_uitval set gemeld_op = null, verzoek = null, pogingen = 0 where gemeld_op is not null;
    return false;
  end if;
  select * into v_rij from public.bot_uitval where id = 1 for update;
  if v_rij.webhook is null then return false; end if;
  if v_rij.gemeld_op is not null then
    -- Al verstuurd. Alleen opnieuw als Discord het niet aannam, en hooguit vijf keer.
    if v_rij.verzoek is null or v_rij.pogingen >= 5 then return false; end if;
    select status_code into v_status from net._http_response where id = v_rij.verzoek;
    if not found then return false; end if;
    if v_status between 200 and 299 then
      update public.bot_uitval set verzoek = null where id = 1;
      return false;
    end if;
  end if;
  v_rij.verzoek := net.http_post(url := v_rij.webhook, body := jsonb_build_object(
    'content', '🔴 **De bot is offline** sinds ' || to_char(v_gezien at time zone 'Europe/Amsterdam', 'HH24:MI')
      || '. Tot hij terug is gebeurt er niets: geen felicitaties, ranks of events. Kijk in Railway of hij draait.',
    'allowed_mentions', jsonb_build_object('parse', '[]'::jsonb)));
  update public.bot_uitval set gemeld_op = now(), verzoek = v_rij.verzoek, pogingen = pogingen + 1 where id = 1;
  return true;
end $$;

-- Alleen waar deze uitbreidingen bestaan (Supabase wel, een kale Postgres in de tests niet).
do $$ begin
  if (select count(*) from pg_available_extensions where name in ('pg_cron', 'pg_net')) = 2 then
    create extension if not exists pg_net with schema extensions;
    create extension if not exists pg_cron;
    perform cron.schedule('bot-uitval', '*/5 * * * *', 'select public.meld_bot_uitval()');
    -- Het logboek van pg_cron groeit anders door.
    perform cron.schedule('cron-logboek', '17 3 * * *',
      $c$delete from cron.job_run_details where end_time < now() - interval '7 days'$c$);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- Vangnet (27-12): bot en dashboard werken alleen met de service-role key. De publieke rollen krijgen
-- dus nergens rechten, ook niet op tabellen die er later bij komen. RLS blijft daarnaast aan.
-- ---------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
-- Supabase geeft nieuwe tabellen niet meer vanzelf aan de service-role (sinds 30-10-2026).
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
-- Nieuwe functies krijgen standaard rechten voor iedereen (PUBLIC); dat kan alleen zonder "in schema".
alter default privileges revoke execute on functions from public;
alter default privileges in schema public grant execute on functions to service_role;
