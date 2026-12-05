# Osoba 1: jezgro igre

Pre početka pročitaj [PROJECT_CONTEXT.md](../PROJECT_CONTEXT.md) (odeljci 4 i 5) i [00-interfejsi.md](../00-interfejsi.md).

## Tvoja uloga u jednoj rečenici
Praviš samu trku: avion koji leti kroz mrežu 3x3, sa gasom, timetravel-om, preprekama, tokenima, boostovima i duhom. Igra je samostalan modul koji prima podešavanja i vraća rezultat.

## Tvoji folderi
- `src/game/` (samo ti menjaš)
- `src/dev/game/` (tvoja probna stranica)

Ne menjaš: `src/controls`, `src/hud`, `src/mobile`, `src/screen`, `src/api`, `supabase`. Za `shared/` je potreban dogovor tima.

## Šta isporučuješ
```ts
export function startRace(container: HTMLElement, config: RaceConfig, hooks: RaceHooks): RaceHandle;
```
Tačan opis tipova je u [00-interfejsi.md](../00-interfejsi.md).

## Šta koristiš od drugih i čime ga menjaš dok ne stigne

| Treba ti | Od koga | Do tada koristiš |
|---|---|---|
| Kontrole (`InputSource`) | osoba 2 | Svoju tastaturu na probnoj stranici: strelice za smer, Shift za gas |
| Modeli (`loadModel`) | osoba 2 | Primitive: kupa za avion, sfera za token, kocka za prepreku, prsten za boost. `loadModel` u početku vraća `null` |
| Teme (`THEMES`) | osoba 2 | Jedna podrazumevana tema (dve boje gradijenta) |
| Staza (`shared/track.json`) | osoba 2 | `shared/track.test.json` |
| `positionAt`, `timeAtZ`, `countCoins`, `coinsAt` | osoba 4 | Privremeno svoje funkcije sa istim potpisom iz `00-interfejsi.md`, posle zameniš importom iz `shared/scoring/` |

Nikoga ne čekaš. HUD, kontrole na dodir i backend nisu tvoja briga: njih povezuje osoba 3 na ekranu igre.

## Probna stranica `/dev/game`
- Pokreće `startRace` sa probnom stazom, tastaturom i lažnim duhom iz `shared/mocks/ghost.json`.
- U uglu ispisuje `RaceState` kao običan tekst (umesto pravog HUD-a).
- Dugme „Restart“.
- Na kraju ispisuje `RaceResult` i veličinu snimka u KB.
- Ovde se radi celo podešavanje osećaja igre.

## Zadaci, po redu

### Faza 1: osnova (do 40% vremena)
1. **Scena i kamera.** Three.js scena, uspravan ekran, kamera iza i iznad aviona, gleda iskosa unapred. Pozadina u gradijentu teme. Okvir mreže 3x3 (tanke linije ili tačke) da igrač vidi polja.
2. **Fiksni korak simulacije.** Simulacija radi tačno `SIM_HZ` puta u sekundi, nezavisno od frekvencije ekrana (akumulator vremena). Crtanje interpolira između dva koraka. Ovo je obavezno zbog poštenog rezultata.
3. **Kretanje napred i gas.** Brzina teži ka `SPEED_MIN + (SPEED_MAX - SPEED_MIN) * throttle`, brzinom `THROTTLE_RESPONSE`. Pri gasu 0 avion ne staje.
4. **Mreža 3x3 i timetravel.**
   - Avion je uvek u jednom polju (`col: GridCol`, `level: GridLevel`) ili u prelasku između dva. Pozicija centra polja: `x = (col - 1) * CELL_SIZE`, `y = (level - 1) * CELL_SIZE`.
   - Na pokret džojstika (`dx`, `dy`) počinje prelazak u susedno polje, uključujući dijagonalno. Na ivici mreže se pokret van mreže ignoriše po toj osi.
   - Trajanje: `TIMETRAVEL_MIN_MS + (TIMETRAVEL_MAX_MS - TIMETRAVEL_MIN_MS) * throttle`, određeno **u trenutku početka** prelaska (uz `AGENT_BOOSTS['gemini'].timetravelMult` u prvih 5 s ako je agent `gemini`).
   - Kretanje tokom prelaska je **linearno** po x i y (vizuelni ease možeš dodati samo na nagib aviona, ne na poziciju). Ovo je bitno da bi server mogao tačno da rekonstruiše putanju.
   - Tokom prelaska pamti se najviše jedan sledeći pokret i izvršava se odmah posle.
   - Isti pokret koji se drži ne ponavlja prelazak: novi prelazak tek kad se džojstik vrati u centar ili promeni smer.
5. **Objekti staze.** Učitavanje `TrackData` (`track_version`, `length_z`, `objects` sa `col` i `level`), prikaz objekata ispred aviona (samo oni u vidnom polju, npr. narednih 200 jedinica). Pravilo pogotka iz [00-interfejsi.md](../00-interfejsi.md), odeljak 9.
   - token: nestaje, `coins + 1`, kratak efekat (za agenta `copilot` u prvih `durationMs` koristi se radijus `AGENT_BOOSTS['copilot'].radius`, inače `HIT_RADIUS`)
   - prepreka: brzina × `OBSTACLE_SPEED_MULT` u trajanju `OBSTACLE_PENALTY_MS`, treptanje aviona, bez umiranja (prva prepreka se ignoriše ako je aktivan štit agenta `chatgpt`)
   - boost: brzina × `BOOST_SPEED_MULT` u trajanju `BOOST_DURATION_MS`
6. **Odbrojavanje i cilj.** 3, 2, 1, pa start (`t = 0`). Kad `z >= track.length_z`, trka je gotova i `result` se razrešava.
7. **`RaceHooks`.** `onState` oko 10 puta u sekundi, `onPosition` najviše 10 puta u sekundi sa `PlanePosition` **u jedinicama sveta** (NE množeno sa `POS_SCALE`).

**Kraj faze 1:** na `/dev/game` se odigra cela trka tastaturom i dobije se `RaceResult`.

### Faza 2: snimak i duh
8. **Snimanje.** Na svakih `GHOST_SAMPLE_MS` upisuješ `[t, z, x, y]` (gde su `z, x, y` u jedinicama sveta × `POS_SCALE`, zaokruženo na cele brojeve; centri polja po `x, y` su `-300, 0, +300`). **Dodatno upiši ključni snimak na početku i na kraju svakog prelaska između polja**, da putanja bude tačna i kad se prelazak dogodi između dva redovna snimka (posebno za Gemini `72 ms`). Poslednji snimak je tačno na cilju (`z >= track.length_z`, `t = timeMs`).
9. **Duh.** Ako `config.ghost` postoji: proziran avion (oko 40%) sa nadimkom iznad, pozicija iz `positionAt(ghost.path, t)` (vraća jedinice sveta). Duh se ne sudara ni sa čim i ne skuplja tokene.
10. **`ghostDeltaMs`.** Razlika korigovanog vremena na trenutnom `z` igrača: uzmi `ghostTimeAtZ = timeAtZ(ghost.path, z)` i `ghostCoinsAtZ = coinsAt(ghost.path, track, ghost.agent, ghostTimeAtZ)`, pa izračunaj `(timeMs - coins * COIN_VALUE_MS) - (ghostTimeAtZ - ghostCoinsAtZ * COIN_VALUE_MS)`. Negativno znači da je igrač ispred; `null` ako nema duha ili `ghostTimeAtZ === null`.
11. **Boostovi agenata** iz `AGENT_BOOSTS`: `start-speed` (`speedMult`, `durationMs`), `shield` (`count`), `coin-magnet` (`radius: 4.5` u jedinicama sveta za tokene prvih `durationMs`), `fast-travel` (`timetravelMult: 0.6` prvih `durationMs`).

### Faza 3: doterivanje
12. Modeli i teme od osobe 2 (`loadModel`, `THEMES[config.theme]`), uz rezervni primitiv i rezervnu temu ako model ili tema još ne postoje.
13. Nagib aviona pri prelasku, tragovi iza aviona, efekti za token, prepreku i boost.
14. Performanse: cilj 60 FPS na prosečnom Android telefonu. Ponovna upotreba objekata (pooling), bez stvaranja novih objekata u svakom frejmu, senke isključene.
15. Zajedno sa osobom 2 podesi osećaj: brzine, timetravel, razmak objekata.

## Gotovo je kada
- Trka traje 30–45 s na pravoj stazi (`shared/track.json`).
- Isti ulaz daje isti rezultat na dva različita telefona (fiksni korak).
- Snimak je ispod 15 KB, a `countCoins(path, track, agent)` na serveru daje isti broj kao igra (uključujući Copilot magnet i Gemini prelaske).
- `destroy()` posle 20 uzastopnih trka ne ostavlja curenje memorije.

## Na šta paziti
- Ne koristi `Date.now()` za vreme trke, nego brojač koraka simulacije × (1000 / `SIM_HZ`).
- Kad je kartica u pozadini (`visibilitychange`), pauziraj. Inače će akumulator posle povratka pokušati da nadoknadi sekunde.
- iOS Safari: proveri da canvas ne skroluje stranicu (`touch-action: none` na kontejneru).
- Ne crtaj HUD na canvas-u: HUD je HTML sloj osobe 2.

## Usklađivanje sa drugima
- Sa osobom 4: pravilo pogotka, boostovi agenata i format snimka moraju biti isti. Testirajte rano: pošalji osobi 4 nekoliko pravih snimaka iz `/dev/game`.
- Sa osobom 2: dimenzije i orijentacija modela (staza ide u smeru `+z`, nos aviona je okrenut ka `+z`, `+y` je gore, raspon krila aviona oko 2 jedinice).
