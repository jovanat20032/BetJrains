# Osoba 4: backend i deploy

Pre početka pročitaj [PROJECT_CONTEXT.md](../PROJECT_CONTEXT.md) (odeljci 5, 6, 7, 9 i 10), [00-interfejsi.md](../00-interfejsi.md) i [API_CONTRACTS.md](../API_CONTRACTS.md).

## Tvoja uloga u jednoj rečenici
Praviš sve što se dešava na serveru: bazu, izdavanje dozvola za vožnju, proveru rezultata, računanje tokena, tabelu, procenat, izbor duha i prenos uživo, kao i klijent koji ostatak aplikacije koristi za sve to. Tvoj je i deploy.

## Tvoji folderi
- `supabase/` (migracije baze, Edge Functions)
- `src/api/` (`index.ts`, `api.real.ts`, `api.mock.ts`)
- `shared/scoring/` (računanje rezultata, deli se sa igrom — čist TypeScript, bez DOM/Three.js za Vite i Deno)
- `scripts/` (skripte za testiranje i punjenje baze)
- podešavanje Vercel-a i promenljivih okruženja

Ne menjaš: `src/game`, `src/controls`, `src/hud`, `src/assets`, `src/themes`, `src/mobile`, `src/screen`.

## Šta isporučuješ
1. `src/api` sa funkcijama iz [00-interfejsi.md](../00-interfejsi.md), odeljak 8 (uključujući mapiranje `camelCase` ↔ Supabase `snake_case` iz [API_CONTRACTS.md](../API_CONTRACTS.md)).
2. `shared/scoring` sa funkcijama iz [00-interfejsi.md](../00-interfejsi.md), odeljak 9.
3. Supabase projekat sa bazom i Edge Functions.
4. Deploy na Vercel, sa promenljivim okruženja.

**U prvom satu** napravi `api.mock.ts` sa svim funkcijama (uključujući `getRunGhost` i `sendLiveFinish`, vraća podatke iz `shared/mocks/`, sa malim kašnjenjem od 200–500 ms da liči na pravu mrežu). Osoba 3 od tog trenutka radi nezavisno od tebe.

## Šta koristiš od drugih

| Treba ti | Od koga | Do tada koristiš |
|---|---|---|
| Staza (`shared/track.json`) | osoba 2 | `shared/track.test.json` |
| Pravi snimci vožnji | osoba 1 | Snimke koje generiše tvoja skripta (avion ide pravo sredinom, menja polja na zadatim mestima) |

Nikoga ne čekaš.

## Zadaci, po redu

### Faza 1 (do 40% vremena)

1. **Supabase projekat** i promenljive okruženja (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_USE_MOCK_API`, `VITE_APP_PUBLIC_URL`, i samo na serveru `SUPABASE_SERVICE_ROLE_KEY`). Ključeve ne stavljati u repozitorijum.

2. **Baza** (migracija u `supabase/migrations/`). Tabele `players`, `run_tickets`, `runs` iz [PROJECT_CONTEXT.md](../PROJECT_CONTEXT.md), odeljak 9. Dodatno:
   - pogled / RPC `get_leaderboard`: **najbolja validna vožnja svakog igrača** za trenutni `track_version` (polja: `rank`, `run_id`, `player_id`, `nickname`, `agent`, `time_ms`, `coins`, `score_ms`, `created_at` — **nikad** kolona `ghost`), sortirano po `score_ms ASC, created_at ASC` (pri jednakom rezultatu bolji je onaj ko je ranije postigao rezultat)
   - indeks na `runs (track_version, score_ms) where valid`

3. **Bezbednost (RLS).**
   - Anonimni klijent sme samo da **čita** tabelu preko `get_leaderboard` (bez kolone `ghost`), kao i pojedinačnog duha po `run_id` za `getRunGhost` (idle ponavljanje najbolje vožnje na `/screen`).
   - Upis u `players`, `run_tickets` i `runs` ide **samo kroz Edge Functions** (service role ključ je samo na serveru).
   - Bez ovoga bilo ko može da upiše rezultat direktno u bazu i zaobiđe proveru.

4. **`shared/scoring/`.**
   - `scoreMs(timeMs, coins) = timeMs - coins * COIN_VALUE_MS`
   - `positionAt(path, tMs)`: linearna interpolacija između dva snimka, vraća `PlanePosition` **u jedinicama sveta** (podeljeno sa `POS_SCALE`).
   - `timeAtZ(path, z)`: vreme `t` (ms) kada je avion prešao zadato `z` u jedinicama sveta (`null` ako nije dostigao `z`; koristi igra za `ghostDeltaMs`).
   - `countCoins(path, track, agent)` i `coinsAt(path, track, agent, tMs)`: za svaki token nađi dva snimka između kojih je avion prešao `z` tokena, interpoliraj `x, y` i `t` na tom `z`, pa uporedi sa centrom polja (`x = (col - 1) * CELL_SIZE`, `y = (level - 1) * CELL_SIZE`). Radijus za tokene je `AGENT_BOOSTS['copilot'].radius` (`4.5`) ako je `agent === 'copilot'` i `t <= AGENT_BOOSTS['copilot'].durationMs`, inače `HIT_RADIUS` (`1.2`).
   - `validatePath(path, track, timeMs, agent)`, vidi zadatak 7.
   - Testovi (Vitest): ručno napravljene putanje sa poznatim brojem tokena, uključujući prelazak dijagonalno preko tokena, Copilot magnet i Gemini brze prelaske (`72 ms`).

5. **Edge Function `register-player`.** Prima nadimak, agenta i opcioni postojeći `id` (inače `src/api/` čita/generiše UUID v4 u `localStorage` pod `betjrains_player_id`). Proverava nadimak (2–16 karaktera, filter za psovke), radi upsert u `players`, vraća `Player`.

6. **Edge Function `start-run`.** Prima `{ player_id, agent, theme_id }` (klijent `startRun(playerId, agent, themeId)`). Proverava da `player_id` postoji, pravi dozvolu vožnje (`run_tickets`), bira duha (zadatak 9), vraća `RunStart` (`ticket`, `track_version`, `ghost`).

7. **Edge Function `submit-run`.** Prima `RunSubmit` (`ticket`, `playerId`, `agent`, `themeId`, `trackVersion`, `timeMs`, `path`). Redom proverava:
   - dozvola postoji, pripada igraču, nije iskorišćena, nije starija od `RUN_TICKET_TTL_MS`. Odmah je označi kao iskorišćenu.
   - `trackVersion` se poklapa sa trenutnom verzijom `shared/track.json` (`track.track_version`)
   - stvarno proteklo vreme od izdavanja dozvole ≥ `timeMs` (uz malu mrežnu toleranciju)
   - putanja: počinje na `z = 0` i `t = 0`, `t` raste, poslednji snimak je na `z >= track.length_z * POS_SCALE` i ima `t === timeMs` (uz toleranciju)
   - između svaka dva snimka brzina ≤ `SPEED_MAX × BOOST_SPEED_MULT` (uz toleranciju i uz startni boost iz `AGENT_BOOSTS[agent]` za `claude-code`/`junie`)
   - bočno kretanje (`timetravel`): trajanje prelaska je uvek `>= TIMETRAVEL_MIN_MS * agentMult` (uz `AGENT_BOOSTS['gemini'].timetravelMult` u prvih 5 s); pri proveri zavisnosti od gasa uračunati inerciju `THROTTLE_RESPONSE` (procenjeni gas iz `v + (dv/dt) / THROTTLE_RESPONSE` uz toleranciju) da naglo puštanje gasa ne bi lažno odbacilo validnu vožnju
   - `x, y` su uvek unutar mreže (`[-CELL_SIZE * POS_SCALE, +CELL_SIZE * POS_SCALE]`, tj. `-300..+300` uz malu toleranciju zaokruživanja)
   - `timeMs >= track.min_possible_time_ms`
   - tokene računa **sam server** (`countCoins(path, track, agent)`), broj sa telefona se ne koristi
   - ako bilo šta ne prođe: upis sa `valid = false` i razlogom u posebnoj koloni `invalid_reason`
   - vraća `RunSubmitResult`: `runId`, `valid`, `timeMs`, `coins`, `scoreMs`, `rank`, `percentile`, `isPersonalBest`, `isTop10`

8. **Procenat.** `percentile = 100 × (broj drugih igrača čiji je najbolji score_ms lošiji od ovog) / (ukupan broj igrača - 1)`. Ako je igrač jedini, 100.

9. **Izbor duha** ([PROJECT_CONTEXT.md](../PROJECT_CONTEXT.md), odeljak 5.2):
   - igrač nema validnu vožnju: duh prvog na tabeli
   - ima: najslabija vožnja u opsegu `[best × 0.90, best)` po `score_ms`, nasumično između 3 najbliže
   - nema takve: prva bolja na tabeli
   - igrač je prvi: njegova najbolja vožnja
   - baza prazna: `null`
   - samo vožnje sa trenutnom `track_version`

**Kraj faze 1:** skripta `scripts/simulate.ts` registruje 50 lažnih igrača, odigra po nekoliko vožnji i proveri da tabela, procenat i izbor duha rade. Plus jedan namerno lažan rezultat koji mora biti odbijen.

### Faza 2

10. **`api.real.ts`** sa svim funkcijama kao `api.mock.ts` (uključujući `getRunGhost` i `sendLiveFinish`) i mapiranjem `camelCase` ↔ `snake_case`. `index.ts` bira jednu od njih po `VITE_USE_MOCK_API`. Pre spajanja proveri da mock vraća potpuno isti oblik podataka kao pravi backend.

11. **Realtime.**
    - `subscribeLeaderboard`: pretplata na Postgres Changes za `INSERT` / `UPDATE` na `runs` (`valid = true`, trenutni `track_version`) iz [API_CONTRACTS.md](../API_CONTRACTS.md) §5.2 — pri promeni klijent ponovo učita top 10 preko `getLeaderboard(10)` (opciono uz broadcast okidač ako zatreba).
    - `sendLivePosition` / `sendLiveFinish` / `subscribeLivePlanes`: Supabase Realtime Broadcast kanal `live-race`, bez upisa u bazu, sa događajima `pos` (`t, z, x, y` u jedinicama sveta) i `finish` (`{ player_id }`). Klijent ograničava slanje na `LIVE_POSITION_HZ` (5 Hz). `subscribeLivePlanes` skuplja poslednju poziciju po igraču, briše igrača na `finish` i čisti neaktivne posle `LIVE_PLANE_TIMEOUT_MS` (`2000 ms`) mereno **lokalnim satom** (`receivedAt`), nikad satom telefona.

12. **Ponovni pokušaji u klijentu.** `submitRun` pokušava ponovo pri grešci mreže (3 pokušaja, sa pauzom), a dozvola vožnje ostaje važeća dok ne istekne.

### Faza 3

13. **Opterećenje.** Skripta koja simulira 50 istovremenih igrača (start, 40 s pozicija uživo, slanje). Proveri da Realtime i Edge Functions to izdrže na besplatnom planu.
14. **Administracija.** Kratko uputstvo (u ovom fajlu ili README) kako se kroz Supabase panel uklanja vožnja (`valid = false`) ili nadimak sa tabele, i kako se tabela resetuje.
15. **Deploy.** Produkcijski URL na HTTPS-u, QR kod vodi na njega (`VITE_APP_PUBLIC_URL`). Proba sa telefonom na mobilnim podacima, bez Wi-Fi mreže.

## Gotovo je kada
- Lažan rezultat poslat iz konzole pretraživača ne ulazi u tabelu.
- Pravi snimak iz igre osobe 1 prolazi proveru, a `countCoins(path, track, agent)` daje isti broj kao igra.
- Tabela na glavnom ekranu se osveži za manje od 2 s posle završene trke.
- 50 istovremenih igrača ne obara ništa.

## Na šta paziti
- Tolerancije u proveri neka budu blage (npr. 10–15%). Bolje da poneki sumnjiv rezultat prođe nego da se odbije pravi igrač pred celim štandom.
- Kad osoba 2 promeni `shared/track.json` i `track_version`, ista staza mora stići i na server (Edge Function je učitava iz `shared/track.json` pri deploy-u).
- Ne vraćaj kolonu `ghost` u upitima za tabelu; duha čitaj samo u `start-run` i `getRunGhost`.

## Usklađivanje sa drugima
- Sa osobom 1: što ranije uzmi prave snimke iz `/dev/game` i propusti ih kroz `validatePath` i `countCoins` (uključujući Copilot i Gemini).
- Sa osobom 2: nova `track_version` u `shared/track.json` = novi deploy Edge Functions.
- Sa osobom 3: svaka izmena oblika odgovora ide prvo u `shared/types.ts` i [00-interfejsi.md](../00-interfejsi.md) (uz dogovor), pa u mock i pravi API istovremeno.
