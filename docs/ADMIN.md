# BetJrains — admin uputstvo (Web `/admin` + Supabase)

## Web Admin Panel (`/admin`)

Dostupan na ruti `/admin` sa prijavom (username + password), statistikom (igrači, vožnje, crash rate, AI agenti, IDE teme, anti-cheat razlozi), moderacijom igrača/vožnji i resetom baze (koji odmah osvežava `/screen`).

**Aktivacija za live Supabase (jednom):**
```bash
# 1. Postavi admin lozinku (opciono i ADMIN_USERNAME, default je "admin")
npx supabase secrets set ADMIN_PASSWORD="tvoja-jaka-lozinka" --project-ref hdhzbuyuxeejminkvhor

# 2. Deploy-uj admin Edge Function (ili npm run deploy:functions)
npm run sync:functions
npx supabase functions deploy admin --project-ref hdhzbuyuxeejminkvhor --use-api
```
U lokalnom mock režimu (`VITE_USE_MOCK_API=true` ili bez Supabase `.env` varijabli), `/admin` radi nad lokalnom mock bazom sa demo kredencijalima `admin` / `betjrains`.

---

## Ručni SQL upiti (Supabase SQL Editor)

Ručni SQL upiti se mogu izvršiti u **SQL Editor**-u →
https://supabase.com/dashboard/project/hdhzbuyuxeejminkvhor/sql/new
Upit nalepiš i klikneš **Run**. Tabela na `/screen` se osvežava sama u roku od ~15 s (ili odmah posle sledeće vožnje).

## Pronađi igrača ili vožnju

```sql
-- igrači po nadimku (deo imena, bez obzira na velika/mala slova)
select id, nickname, agent, hidden, created_at from players where nickname ilike '%deo_imena%';

-- trenutna tabela (isto što vidi /screen)
select * from get_leaderboard(50);

-- sve vožnje jednog igrača
select id, valid, invalid_reason, time_ms, coins, score_ms, agent, created_at
from runs where player_id = '<player_id>' order by created_at desc;
```

## Ukloni vožnju sa tabele

```sql
update runs set valid = false, invalid_reason = 'admin' where id = '<run_id>';
```
Igrač ostaje na tabeli sa svojom sledećom najboljom validnom vožnjom (ako je ima). Vraćanje: `set valid = true, invalid_reason = null`.

## Sakrij nadimak (uvredljiv nadimak)

```sql
update players set hidden = true where id = '<player_id>';
```
Igrač nestaje sa tabele i više se ne koristi kao duh. Vraćanje: `hidden = false`.
Ako hoćeš samo da mu promeniš ime (ostaje na tabeli):
```sql
update players set nickname = 'Igrač' where id = '<player_id>';
```

## Reset tabele (npr. pre otvaranja štanda)

Obriši **sve** vožnje i igrače (test podaci, `Sim…`, `Load…`, `Int…`):
```sql
truncate runs, run_tickets, players;
```
Samo test igrači, a pravi ostaju:
```sql
delete from players where nickname ~ '^(Sim|Load|Int)[0-9]+$';
```
(vožnje i dozvole se brišu automatski zajedno sa igračem.)

Telefoni koji su već registrovani pamte svoj `player_id`; posle `truncate` se pri sledećoj igri ponovo registruju sami (nadimak je sačuvan na telefonu).

## Nova verzija staze

Kad osoba 2 promeni `shared/track.json` i `track_version`: samo ponovo deploy-uj funkcije
(`npm run sync:functions` pa `npx supabase functions deploy register-player start-run submit-run --project-ref hdhzbuyuxeejminkvhor --use-api`).
Funkcije same prebace `app_config.track_version`; stare vožnje tada nestaju sa tabele (ostaju u bazi).

## Zašto je vožnja odbijena?

```sql
select invalid_reason, count(*) from runs where not valid group by 1 order by 2 desc;
```
Značenje kodova: `shared/scoring/validate.ts` (npr. `speed_too_high`, `timetravel_too_fast`, `obstacle_not_slowed`),
plus `ticket_expired`, `agent_mismatch`, `track_version_mismatch`, `faster_than_wall_clock` iz `submit-run`.
Ako vidiš mnogo odbijenih vožnji pravih igrača, javi osobi 4: tolerancije su u `shared/scoring/validate.ts`.
