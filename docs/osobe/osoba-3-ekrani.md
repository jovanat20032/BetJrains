# Osoba 3: ekrani aplikacije i glavni ekran

Pre početka pročitaj [PROJECT_CONTEXT.md](../PROJECT_CONTEXT.md) (odeljci 2, 3 i 6), [00-interfejsi.md](../00-interfejsi.md) i [API_CONTRACTS.md](../API_CONTRACTS.md).

## Tvoja uloga u jednoj rečenici
Praviš sve ekrane oko trke: na telefonu tok od nadimka do rezultata, a na štandu glavni ekran sa tabelom, QR kodom, animacijom za top 10 i avionima uživo. Ti povezuješ igru, kontrole, HUD i backend u jednu celinu.

## Tvoji folderi
- `src/mobile/` (ekrani na telefonu)
- `src/screen/` (glavni ekran)
- `src/main.ts` / `src/app/` (rutiranje, globalni stilovi)

Ne menjaš: `src/game`, `src/controls`, `src/hud`, `src/assets`, `src/themes`, `src/api`, `supabase`.

## Šta koristiš od drugih i čime ga menjaš dok ne stigne

| Treba ti | Od koga | Do tada koristiš |
|---|---|---|
| `startRace` | osoba 1 | **Lažna igra** u `src/mobile/mockRace.ts`, sa istim potpisom: pokazuje odbrojavanje, šalje izmišljen `RaceState`, a dugme „Završi“ razrešava `result` izmišljenim rezultatom |
| `createTouchControls`, `createHud` | osoba 2 | Stub verzije osobe 2 (postoje od prvog sata) |
| `AGENTS`, `THEMES`, `AVAILABLE_THEMES` | osoba 2 | Stub verzije (nazivi bez logoa, jedna tema) |
| ceo `src/api` | osoba 4 | `api.mock.ts` uz `VITE_USE_MOCK_API=true` (postoji od prvog sata) |

Prelazak sa lažne na pravu igru je zamena jednog importa. Zato **lažna igra mora imati potpuno isti potpis** kao prava.

## Tehnologija za ekrane
Predlog: obični TypeScript sa malim brojem zavisnosti, ili Preact ako ti je lakše sa komponentama. Bitno je da aplikacija ostane mala. Ne koristiti velike UI biblioteke.

## Zadaci: telefon

### 1. Tok i rutiranje
Ruta `/`. Ekrani idu redom: **Nadimak → Agent → Staza → Trka → Rezultat**. „Igraj ponovo“ vodi direktno na Trku, sa istim agentom i stazom. Mala dugmad „Promeni agenta/stazu“ na ekranu rezultata.

Igrač se pamti u `localStorage` (`betjrains_player_id`, `betjrains_nickname`, `betjrains_agent`, + poslednja tema). Ako postoji, aplikacija počinje odmah od izbora staze, uz mogućnost promene nadimka.

### 2. Ekran nadimka
- Polje za unos, 2–16 karaktera, bez razmaka na početku i kraju.
- Jednostavan filter za psovke (lista reči na srpskom i engleskom, poređenje bez velikih slova i bez dijakritika).
- Dugme „Dalje“ aktivno tek kad je unos ispravan.

### 3. Ekran izbora agenta
- Mreža kartica iz `AGENTS`: logo, naziv, kratak opis boosta.
- Posle izbora: `registerPlayer(nickname, agent, existingId)`, čuvanje `Player` u `localStorage`.

### 4. Ekran izbora staze
- Kartice iz `AVAILABLE_THEMES`: naziv i gradijent kao pozadina kartice.
- Napomena ispod: „Sve staze su iste težine“.

### 5. Ekran trke (ovde se sve povezuje)
```ts
const run = await startRun(player.id, agent, themeId);  // dozvola voznje i duh
const input = createTouchControls(controlsEl);
const hud = createHud(hudEl);
const race = startRace(gameEl, {
  track, ghost: run.ghost, agent, theme: themeId, input,
}, {
  onState: (s) => hud.update(s),
  onPosition: (p) => sendLivePosition({
    playerId: player.id,
    nickname: player.nickname,
    agent,
    ...p, // t, z, x, y u jedinicama sveta
  }),
});
const result = await race.result;
sendLiveFinish(player.id);
const submit = await submitRun({
  ticket: run.ticket,
  playerId: player.id,
  agent,
  themeId,
  trackVersion: track.track_version,
  timeMs: result.timeMs,
  path: result.path,
});
```
- Raspored slojeva: igra preko celog ekrana, HUD gore, kontrole dole.
- Staza (`shared/track.json`) se učitava jednom, pri prvom ulasku, pa kešira.
- Ako `startRun` ne uspe (nema mreže): igra se ipak pokreće bez duha, a rezultat se šalje kasnije (vidi 7).
- Pri izlasku sa ekrana (npr. ako igrač prekine trku pre cilja) pozovi `sendLiveFinish(player.id)` i `destroy()` na igri, kontrolama i HUD-u.
- Zaključaj uspravnu orijentaciju gde je moguće. Ako je telefon položen, prikaži poruku „Okreni telefon uspravno“.

### 6. Ekran rezultata
- Veliko: korigovano vreme (rezultat).
- Ispod: vreme do cilja, broj tokena (od servera), „Bolji si od X% igrača“, mesto na tabeli.
- Ako je lični rekord: oznaka „Novi lični rekord“.
- Ako je top 10: posebna poruka i uputstvo da pogleda veliki ekran.
- Dugme **Igraj ponovo** (veliko).
- Dok čeka odgovor servera: animacija učitavanja, najviše nekoliko sekundi.

### 7. Rad bez mreže
- Ako `submitRun` ne uspe: rezultat se čuva u `localStorage` i šalje ponovo (npr. na 5 s, i pri sledećem otvaranju aplikacije).
- Igrač vidi svoje vreme i tokene odmah (iz `RaceResult`), a procenat i mesto kad server odgovori.

## Zadaci: glavni ekran (`/screen`)

Ekran se gleda sa 2–3 metra, na TV-u u položenom formatu (1920×1080). Sve mora biti krupno i čitljivo.

### 8. Raspored
- Levo (oko 40%): **tabela** top 10: mesto, logo agenta, nadimak, tokeni, rezultat.
- Desno (oko 60%): **staza uživo**.
- Ugao: **QR kod** (veliki, bar 250 px) sa tekstom „Skeniraj i leti“. Link iz promenljive okruženja `VITE_APP_PUBLIC_URL`. Biblioteka `qrcode`.

### 9. Tabela
- Početno: `getLeaderboard(10)`, pa `subscribeLeaderboard`.
- Kad se red promeni, kratka animacija pomeranja.

### 10. Staza uživo
- Šematski 2D prikaz (ne Three.js): staza kao duga traka od starta do cilja (`0 .. track.length_z`), avioni kao logoi agenata sa nadimkom, pomeraju se po `z` (i po potrebi `x`/`y` u jedinicama sveta).
- Podaci iz `subscribeLivePlanes` (koji sam prima `pos` i `finish` događaje i čisti neaktivne avione posle `LIVE_PLANE_TIMEOUT_MS` = 2 s mereno lokalnim satom na `/screen`).
- Glatko pomeranje između dva podatka (interpolacija).
- Kad niko ne igra: tekst „Budi prvi na stazi!“ ili ponavljanje najbolje vožnje — dohvati duha preko `getRunGhost(top[0].runId)` i puštaj poziciju sa `positionAt(ghost.path, t)` iz `shared/scoring/`.

### 11. Animacija za top 10
- Kad nova tabela sadrži igrača koji ranije nije bio u top 10, ili se popeo: preko celog ekrana na oko 4 s nadimak, logo agenta i mesto.
- Ako stigne više takvih odjednom, prikazuju se jedan za drugim (red čekanja).

### 12. Stabilnost
- Glavni ekran radi satima bez osvežavanja: bez curenja memorije, ponovno povezivanje ako veza pukne.
- Fullscreen na pritisak tastera `F`.

## Redosled
1. Faza 1 (do 40% vremena): tok na telefonu sa lažnom igrom i lažnim API-jem (1–6), glavni ekran sa tabelom i QR kodom (8, 9).
2. Faza 2: spajanje sa pravom igrom, kontrolama i HUD-om, rad bez mreže (7), staza uživo (10), animacija (11).
3. Faza 3: stabilnost (12), izgled svih ekrana u stilu tema, testiranje na telefonima.

## Gotovo je kada
- Novi igrač stiže od skeniranja QR koda do starta trke za manje od 20 s.
- Ceo tok radi i sa `VITE_USE_MOCK_API=true` i sa pravim backendom, bez izmene koda.
- Glavni ekran radi bez prekida bar 2 sata na probi.

## Usklađivanje sa drugima
- Sa osobom 1: ako ti treba nešto više od igre (npr. pauza), dogovor o izmeni interfejsa.
- Sa osobom 2: veličina i položaj kontejnera za kontrole i HUD.
- Sa osobom 4: formati odgovora iz `api.mock.ts` moraju biti isti kao kod pravog backenda. Ako primetiš razliku, javi odmah.
