# BetJrains: zajednički kontekst projekta

Ovaj dokument je jedinstven izvor istine za tim. Sve odluke o igri, tokovima i tehnologiji upisuju se ovde. Ako se nešto promeni, prvo se menja ovaj dokument, pa tek onda kod.

---

## 1. Pregled

| | |
|---|---|
| Naziv aplikacije | **BetJrains** |
| Tim | BetJrains |
| Kontekst | Hakaton zadatak: igra za štand na sajmu sa oko 500 učesnika |
| Žanr | Trka avionom kroz mrežu 3x3 pozicija, uz skupljanje tokena, protiv duha (ghost) drugog igrača |
| Platforma | Web aplikacija na telefonu (vertikalni ekran) + glavni ekran na štandu |
| Trajanje partije | Cilj 30–45 sekundi |

**Ideja u jednoj rečenici:** posetilac vidi tabelu i avione uživo na velikom ekranu, skenira QR kod, izabere AI agenta kao pilota (što automatski određuje njegov avion) i stazu u bojama JetBrains IDE-a, pa leti kroz stazu, skuplja tokene i trka se protiv duha igrača koji je malo bolji od njega.

---

## 2. Korisnički tok

### 2.1 Na štandu (glavni ekran)
1. Posetilac prilazi štandu i vidi glavni ekran:
   - tabelu najboljih rezultata (leaderboard)
   - šematski prikaz staze sa avionima igrača koji trenutno igraju, uživo
   - QR kod koji vodi na aplikaciju
2. Kada neko uđe u top 10, na ekranu ide animacija i prikazuje se njegovo ime.

### 2.2 Na telefonu
1. Skeniranje QR koda otvara web aplikaciju.
1a. **Izbor moda (DEC-012, DEC-014):** tri dugmeta na prvom ekranu: **Igraj!** (trka protiv duha), **Igraj protiv Junie** (lokalni AI avion, vidi 4.9) i **PvP** (1v1 protiv igrača, vidi 4.10). Na istom ekranu se biraju kontrole (Dodir / Pokret).
2. **Unos nadimka.**
3. **Izbor agenta (pilota):** Claude Code, ChatGPT itd. Logo agenta označava pilota, svaki agent daje mali početni boost (vidi 4.7), a agent automatski određuje odgovarajući vizuelni model aviona (vidi 4.9).
4. ~~Izbor staze~~ — **ukinut (DEC-014):** postoji samo jedna staza, pa posle izbora agenta (ili odmah, za igrača koji se vraća) kreće trka.
5a. U modu 1v1 igrač unosi nadimak protivnika i čeka da se drugi igrač poveže unosom njegovog nadimka; kada se nadimci uzajamno poklope, zakazuje se zajednički start.
6. **Trka** protiv duha (single player: snimljena vožnja; 1v1: uživo putanja drugog igrača; vidi 5).
7. **Ekran rezultata:**
   - rezultat igrača (vreme do cilja, broj tokena, ukupan rezultat)
   - procenat: „Bolji si od X% igrača“
   - dugme **Igraj ponovo**

Nadimak i agent se pamte na telefonu (localStorage), pa pri ponovnoj igri igrač ne mora sve iznova da bira. Avion se svaki put određuje iz agenta, ne bira se niti čuva kao nezavisna postavka.

---

## 3. Ekrani

### 3.1 Telefon
| Ekran | Sadržaj |
|---|---|
| Izbor moda | Igraj! / Igraj protiv Junie / PvP, plus izbor kontrola (Dodir / Pokret). Prvi ekran; klik odmah pokreće trku (ili unos nadimka za novog igrača). Posle rezultata dugme „Promeni mod igre“ |
| Nadimak | Polje za unos, dugme Dalje. Validacija: dužina 2–16 karaktera, filter za psovke |
| Izbor agenta | Mreža logoa agenata, uz kratak opis boosta i prikaz aviona koji se automatski dodeljuje svakom agentu |
| Protivnik (1v1) | Unos nadimka protivnika; čeka se uzajamna prijava (svako unese nadimak drugog), zatim se igrači sinhronizovano povezuju |
| Igra | Vertikalni ekran, pogled iskosa odozgo, mreža 3x3. Kontrole: džojstik i gas (vidi 4.3 i 4.4). Prikaz: vreme, broj tokena, razlika u odnosu na duha |
| Rezultat | Vreme do cilja, broj tokena, ukupan rezultat, „Bolji si od X%“, mesto na tabeli, dugme Igraj ponovo |

### 3.2 Glavni ekran (štand)
| Zona | Sadržaj |
|---|---|
| Tabela | Top 10: mesto, nadimak, logo agenta, vreme, tokeni, ukupan rezultat |
| Staza uživo | Šematski prikaz staze, avioni igrača koji trenutno igraju (logo agenta + nadimak) |
| QR kod | Veliki, uvek vidljiv, čitljiv sa 2–3 m |
| Animacija za top 10 | Preko celog ekrana na nekoliko sekundi: ime, agent, mesto |
| Kad niko ne igra | Ponavljanje najbolje vožnje dana |

---

## 4. Gameplay

### 4.1 Kamera i prikaz
- Vertikalni ekran (portrait).
- Kamera iza i iznad aviona, iskosa: između prvog i trećeg lica. Staza se pruža unapred, „u dubinu“ ekrana.

### 4.2 Mreža pozicija 3x3
- Avion se kreće kroz **mrežu 3x3**: tri kolone (levo, centar, desno) i tri nivoa (dole, sredina, gore). Ukupno 9 pozicija.
- Mogući su prelasci u susedna polja, **uključujući dijagonalne** (npr. iz donjeg levog u srednje centralno).

### 4.3 Timetravel: vreme prelaska između polja
- **Timetravel** je vreme potrebno avionu da pređe iz jednog polja mreže u drugo.
- Timetravel **zavisi od gasa**.
- Smer zavisnosti: **što je veći gas, to je prelazak sporiji** (avion pri velikoj brzini teže skreće). To je glavni kompromis u igri: pun gas daje brže vreme do cilja, ali otežava izbegavanje prepreka i skupljanje tokena.
- Formula (gas je vrednost od 0 do 1):

  `timetravel = T_min + (T_max − T_min) × gas`

  Početne vrednosti: `T_min = 120 ms`, `T_max = 400 ms`. Podesiti testiranjem.
- Timetravel se određuje u trenutku početka prelaska, prema trenutnom gasu. Promena gasa tokom prelaska ne menja taj prelazak.
- Dijagonalni prelazak traje isto koliko i prav, jer se avion kreće po obe ose istovremeno.
- Tokom prelaska novi pokret džojstika se pamti (najviše jedan) i izvršava čim se prelazak završi, da kontrole ne deluju kao da ne reaguju.
- Animacija: avion se naginje u smeru prelaska, a nagib je jači pri bržem prelasku.

### 4.4 Kontrole
- **Džojstik:** bira smer prelaska (8 smerova, uključujući dijagonale).
- **Deadzone džojstika:** smer se aktivira tek kada pomeraj pređe `0.30` normalizovanog radijusa; kada je aktivan, ostaje aktivan dok pomeraj ne padne ispod `0.22`. Isti pragovi važe za touch i gamepad, uz histerezu koja sprečava neželjeno okidanje i podrhtavanje oko centra.
- **Gas:** igrač kontroliše brzinu aviona. Gas utiče i na timetravel (4.3).
- Raspored na vertikalnom ekranu: džojstik dole levo (levi palac), gas dole desno (desni palac). Gas kao dugme koje se drži ili kao klizač.
- **Gamepad (eksperimentalno):** u podržanom pregledaču na računaru ili iPhone-u levi analogni štapić upravlja smerom, a desni okidač ili dugme A/✕ drži gas. Na iPhone-u upariti kontroler kroz `Podešavanja > Bluetooth`, otvoriti igru u Safariju i pritisnuti dugme na kontroleru da ga Safari prepozna. HTTPS se preporučuje za pouzdan pristup Gamepad API-ju; dodirne kontrole ostaju dostupne kao rezerva.

### 4.5 Staza, prepreke (roadblocks), tokeni, HP i power-upovi
- Staza je **hardkodovana** i ograničena na **`length_z = 2000`** (`SPEED_MAX = 60`, pun gas ~33 s), podeljena u **4 segmenta po 500 m** sa rastućom težinom (talas prepreka otprilike na svakih ~1,5 s ≈ 90 jedinica):
  - `0 – 500 m`: **2/9** blokiranih polja po talasu
  - `500 – 1000 m`: **3/9** blokiranih polja po talasu
  - `1000 – 1500 m`: **4/9** blokiranih polja po talasu
  - `1500 – 2000 m`: **5/9** blokiranih polja po talasu
- **Oblici prepreka (roadblocks)** na 3×3 matrici: **`1×1`**, **`2×1`**, **`1×2`** i **`2×2`** (predstavljeni kao susedne ćelije na istom `z` sa opcionim `groupId`).
- **4 dev vrste prepreka (`variant`):** `merge-conflict` (*Merge Conflict*), `syntax-error` (*Syntax Error*), `indexing` (*Indexing...*) i `segfault` (*Segfault*).
- **HP aviona (2 HP):**
  - **1. pogodak:** avion privremeno uspori na **60% brzine** samo na **2 sekunde** (`OBSTACLE_SPEED_MULT = 0.6`, `OBSTACLE_PENALTY_MS = 2000 ms`), posle čega se brzina vraća u normalu, dok avion nastavlja da se **dimi** (`hp = 1`) dok ne pokupi `repair-kit`.
  - **2. pogodak:** avion **pada / puca** (`hp = 0`, `crashed = true`, eksplozija), trka se završava, a **do tada osvojeni score se i dalje upisuje** (bez bonusa za prolazak kroz cilj).
  - Kratka zaštita (`OBSTACLE_INVULN_MS = 350 ms`) sprečava da susedne ćelije istog `2×1`/`1×2`/`2×2` bloka udare avion dva puta u istom frejmu.
- **Power-upovi na stazi (3 tipa):**
  - **`repair-kit`**: ako je avion oštećen (`hp === 1`), odmah vraća **+1 HP** (`hp = 2`) i gasi dim.
  - **`magnet` (3 s)**: privlači **sve tokene sa cele 3×3 mreže** koji su u liniji aviona ili do **~1 m ispred** (`TRACK_MAGNET_RADIUS = 10`, `TRACK_MAGNET_Z_AHEAD = 1`) naredne 3 s.
  - **`double-score` (`×2 multiplier`, 3 s)**: naredne 3 s duplira poene od **distance** (`+20/m`) i **tokena** (`+200` umesto `+100`); **NE duplira** speed bonus ni finish time bonus.
- Na stazi postoje i **tokeni (coins)**. Isti `track.json` koriste igra i server.

### 4.6 Rezultat (score)
- **Score je vidljiv od samog početka trke** (`t = 0`) i raste u realnom vremenu (veći skor je bolji):
  - **Distanca:** `+10` poena po pređenom metru (`SCORE_PER_METER = 10`, odnosno `+20/m` dok traje `×2 multiplier`).
  - **Blagi bonus za brzinu:** `max(0, Δz − SPEED_MIN × Δt) × 1.5` (nagrada za vožnju iznad minimalne brzine; **ne duplira se** tokom `×2`).
  - **Tokeni:** **`+100` poena** po tokenu (`COIN_SCORE = 100`, odnosno **`+200`** dok traje `×2 multiplier`).
  - **Bonus za vreme na cilju (samo ako avion prođe cilj bez pada):** `max(0, (60000 − timeMs) × 0.1)` (100 poena za svaku sekundu ispod 60 s; **ne duplira se** tokom `×2`).
- Ako avion **padne (crash)** na 2. udarcu, vožnja se ipak upisuje sa do tada osvojenim skorom (distanca + brzina + tokeni, bez finish bonusa).

### 4.7 Agenti (piloti)
- Agent određuje logo pilota i mali početni boost.
- **Pravilo balansa:** svi agenti moraju dati **jednaku ukupnu prednost**, samo na različit način.

| Agent | Boost |
|---|---|
| Claude Code | Kratko ubrzanje na startu (`1.3×`, 1,5 s) |
| ChatGPT | Štit: upija gubitak HP na prvom udarcu (avion **i dalje dobija slowdown** na 60%) |
| GitHub Copilot | Magnet: tokeni iz susednih polja se privlače prvih 5 s |
| Gemini | Kraći timetravel (brži prelazak između polja) prvih 5 s |
| JetBrains AI / Junie | Kratko ubrzanje na startu (privremeno dok tim ne odabere jedinstven boost) |

### 4.9 Multiplayer: protiv agenta (DEC-012)
- Na stazi su istovremeno **dva aviona**: igračev (start u sredini) i agentov (Junie, start levo, zelen, oznaka `AGENT`). Duh se u ovom modu ne prikazuje.
- Agenta vozi **lokalni bot** u istoj fiksnoj 60 Hz petlji (`src/game/agentBot.ts`): gleda ~1,1 s unapred, izbegava prepreke, kupi tokene, povremeno „ne gleda“ 250–600 ms. Bez mreže i bez API ključa. Podešen malo ispod najboljih igrača (na stazi v2 sa 3 power-upa: ~27 400 prosek, medijana ~28 900, najviše ~29 400), da može da se pobedi.
- **Zauzeto polje:** avion ne može da započne prelazak u polje (col, level) u kom je drugi avion, ili u koje drugi avion upravo prelazi, ako su na manje od `CELL_BLOCK_DZ = 6` jedinica po z. Odbijen prelazak = kratak potres kamere. U istom tiku prednost ima igrač. Avioni u istoj traci koji se sustižu se ne sudaraju.
- **Tokeni i power-upovi su odvojeni** za svaki avion (agent igraču ništa ne „pojede“), pa server proverava igračev snimak bez ikakve izmene.
- Na tabelu ide **samo igračev rezultat**; završna animacija (sletanje / pad) je ista kao u single player-u, agent se tada ne prikazuje.
- Agent se vidi i sa rezultatom: iznad aviona piše `AGENT · <poeni>` uživo, a kad pokupi token/power-up oko njega bljesne efekat (predmet ostaje igraču, jer su pickup-ovi odvojeni). Kad agent stigne do cilja ili padne pre igrača, avion nestane kroz cilj i igrač dobije poruku („Junie je stigao do cilja: X pts“). Kad igrač završi, igra agenta u pozadini odmah „dovozi“ do kraja (bot je deterministički), pa ekran rezultata pokazuje karticu „Pobeda / Poraz / Nerešeno protiv: Junie“ po istom pravilu kao 1v1 (ko prvi padne gubi, inače više poena).
- *Protiv igrača* (1v1 na dva telefona) koristi uzajamni unos nadimaka i uživo ghost putanju drugog igrača (4.10).

### 4.8 Staze (vizuelne teme)
- **DEC-014:** igrač više ne bira stazu; uvek se koristi jedna (prva tema, PyCharm). Ostatak ovog odeljka ostaje kao referenca.
- Staze su u bojama JetBrains IDE-a: PyCharm, IntelliJ IDEA, WebStorm, GoLand, Rider, CLion, RustRover, PhpStorm, itd.
- Sve staze imaju **isti hardkodovani raspored** (4.5). Razlikuju se samo gradijentom i vizuelnim dizajnom.
- Posledice:
  - postoji **jedna zajednička tabela** za sve staze
  - duh sa bilo koje staze može da se pusti na bilo kojoj stazi
- Broj vizuelnih tema za MVP: 3–4.
- Tačne boje gradijenata uzimaju se iz zvaničnih materijala JetBrains brenda.

### 4.9 Model aviona
- Model aviona se automatski određuje izborom agenta; ne postoji zaseban korisnički izbor aviona:
  - Claude Code → Claude plane
  - ChatGPT → ChatGPT Spitfire
  - GitHub Copilot → GitHub Copilot Concorde
  - Gemini → Gemini plane
  - Junie → Junie UFO
- U trku i run zapis se prenosi stabilan `plane_id`, izveden iz izabranog agenta, kako bi se isti model koristio za igrača i ghost.
- Model je isključivo vizuelan i **ne menja** agentov boost, fiziku, bodovanje ili stazu.
- `plane_id` se veže za run na serveru i vraća uz podatke duha; ghost koristi isti model kao izvorni run, sa providnim ghost materijalom.
- Stariji ghost run-ovi bez `plane_id` koriste trenutni izbor igrača kao bezbedan vizuelni fallback.

### 4.10 Multiplayer: protiv igrača (1v1)
- Svaki igrač unosi nadimak drugog igrača. Uparivanje se desi samo kada su oba igrača prisutna i suprotni nadimci se poklapaju bez obzira na velika/mala slova; sopstveni nadimak ne može biti protivnik.
- Posle uzajamnog uparivanja, oba telefona dobijaju isto zakazano vreme starta i pokreću istu stazu.
- Svaki telefon šalje samo pozicije svoje aktivne vožnje preko Realtime Broadcast kanala tog para. Putanja drugog igrača se prikazuje postojećim providnim avionom duha, sa njegovim nadimkom, agentom i modelom aviona; avioni se ne sudaraju i protivnik ne menja fiziku, tokene ni rezultat igrača.
- Pozicije protivnika su samo vizuelni podaci uživo, nisu snimak koji serveru treba za proveru rezultata. Svaki igrač i dalje dobija sopstvenu jednokratnu dozvolu vožnje (`run_ticket`), a server validira i računa samo njegovu prijavljenu putanju.
- Izlazak iz čekaonice/trke zatvara uparivanje. Ako veza sa protivnikom nestane, sopstvena vožnja i dalje može da se završi; duh ostaje na poslednjoj primljenoj poziciji.
- Pozicije stižu ~10 puta u sekundi sa kašnjenjem ~200 ms; da duh ne bi zastajao i skakao, scena ga posle poslednjeg paketa pomera napred poslednjom brzinom, najviše 500 ms (`livePositionAt`).
- **Pobednik duela:** na kraju svoje vožnje svaki telefon šalje protivniku svoj rezultat (poeni, pad, vreme) i ostaje u kanalu dok ne stigne protivnikov. Ko prvi padne (po vremenu trke), gubi: igrač čiji avion padne dok drugi još leti odmah vidi poraz. Ako oba stignu do cilja, pobeđuje više poena; isti poeni ili pad u istom trenutku = nerešeno. Ko napusti trku pre kraja, predaje (osim ako je protivnik već pao pre toga). Na ekranu rezultata je kartica „Pobeda / Poraz / Nerešeno protiv: X“ sa oba rezultata (`src/mobile/duelOutcome.ts`). Na tabelu i dalje ide svaki rezultat posebno.

---

## 5. Duh (ghost) sistem

### 5.1 Koji duh se prikazuje
- **Prva igra:** duh igrača koji je trenutno prvi na tabeli (ako postoji).
- **Svaka sledeća igra:** duh igrača koji je **malo bolji** od igrača, da bi prestizanje delovalo realno.

### 5.2 Algoritam izbora
Poređenje se radi po **ukupnom rezultatu** (korigovano vreme iz 4.6), ne samo po vremenu do cilja. Neka je `best` najbolji ukupni rezultat igrača.
1. Nađi validne vožnje sa rezultatom u opsegu `[best * 0.90, best)`, tj. do 10% bolje.
2. Ako ih ima, izaberi **najslabiju** među njima (najbližu igraču). Opciono: nasumično između 3 najbliže, da se duh ne ponavlja.
3. Ako ih nema, uzmi prvu bolju vožnju na tabeli, bez obzira na razliku.
4. Ako je igrač prvi, prikaži njegovu najbolju vožnju („trka protiv sebe“).
5. Ako nema nijedne vožnje u bazi (prva igra dana), igra se bez duha.

Napomena: pošto rezultat zavisi i od tokena, duh sa boljim rezultatom ne mora fizički biti ispred igrača tokom trke. Indikator na ekranu zato prikazuje razliku u **trenutnom korigovanom vremenu** (vreme do sada − tokeni do sada × 0,5 s), ne samo poziciju.

Duh prikazuje nadimak i logo agenta igrača kome pripada.

### 5.3 Snimanje
- Snima se **pozicija aviona**, ne komande.
- Na svakih 100 ms upisuje se `[t, z, x, y]`:
  - `t`: vreme trke u ms (0 = kraj odbrojavanja)
  - `z`: pređena distanca duž staze
  - `x`: bočna pozicija (kolona i prelazak između kolona)
  - `y`: visina (nivo i prelazak između nivoa)
- Format: ravan niz celih brojeva `[t, z, x, y, t, z, x, y, ...]`. Vožnja od 45 s ima oko 8–10 KB kao JSON.
- Skupljeni tokeni se ne moraju posebno snimati: mogu se izračunati iz putanje i hardkodovane staze. Kod duha se skupljanje tokena ne prikazuje, da ne zbunjuje igrača.

### 5.4 Puštanje
- Linearna interpolacija između dva snimka, prema vremenu trke.
- Duh je proziran (oko 40%), sa nadimkom iznad.
- Duh koristi isti model aviona (`plane_id`) koji je izabran u njegovoj vožnji; stariji run-ovi bez ID-ja koriste avion trenutnog igrača.
- Duh se učitava **pre starta**, da trka radi i ako internet nestane.

---

## 6. Rezultat i rangiranje

- Ekran rezultata prikazuje rezultat, „bolji si od X% igrača“ i dugme Igraj ponovo.
- Na tabeli rezultat zavisi od vremena do cilja i broja tokena (formula u 4.6).
- Procenat = udeo igrača čiji je **najbolji** rezultat lošiji od trenutnog rezultata igrača. Računa se po igraču, ne po vožnji, da neko ko igra 20 puta ne iskrivi statistiku.
- Tabela prikazuje **najbolju vožnju svakog igrača** (jedan igrač = jedan red).
- Pri jednakom rezultatu, bolji je onaj ko je ranije postigao rezultat.

---

## 7. Zaštita od varanja

Publika su programeri, pa se očekuju pokušaji slanja lažnog rezultata iz konzole.

Napomena o nazivima: „tokeni“ su u igri coins koje igrač skuplja. Jednokratna dozvola za vožnju zove se zato **dozvola vožnje (run ticket)**, da se pojmovi ne mešaju.

Mere:
1. Pre trke server izdaje jednokratnu **dozvolu vožnje** i beleži vreme izdavanja.
2. Telefon na cilju šalje dozvolu, vreme do cilja i snimak putanje.
3. Server (Edge Function) proverava:
   - da dozvola postoji, nije iskorišćena i nije istekla
   - da je stvarno proteklo vreme između izdavanja dozvole i prijema rezultata ≥ prijavljenog vremena
   - da poslednji snimak ima isto vreme kao prijavljeno vreme i da je na cilju (`z` = dužina staze)
   - da brzina između dva snimka nikad ne prelazi maksimalnu moguću brzinu (uključujući gas i boostove)
   - da nijedan prelazak između polja nije kraći od timetravel-a koji odgovara gasu u tom trenutku (4.3)
   - da je vreme iznad fizički mogućeg minimuma za stazu
4. **Server sam računa broj tokena** iz snimka putanje i hardkodovane staze. Broj tokena koji pošalje telefon se ne koristi za tabelu (najviše za proveru da se slaže).
5. Ako provera ne prođe: vožnja se čuva sa `valid = false` i ne ulazi u tabelu.
6. Admin može ručno da ukloni vožnju ili nadimak sa tabele.

Tehnički zahtev: igra mora koristiti **fiksni korak simulacije** (npr. 60 koraka u sekundi, nezavisno od frekvencije ekrana). Inače bi telefoni sa ekranom od 120 Hz bili u prednosti ili zaostatku.

---

## 8. Tech stack

| Deo | Tehnologija | Napomena |
|---|---|---|
| Jezik | TypeScript | Ceo projekat |
| Build | Vite | Brz razvoj, mali bundle |
| Igra (telefon) | **Three.js** | Pogled iskosa odozgo i mreža 3x3 su prirodniji u pravom 3D. Low-poly modeli, gradijenti kroz shader ili teksturu |
| Džojstik | `nipplejs` ili sopstvena komponenta | Virtuelni džojstik za dodir |
| Glavni ekran | Ista aplikacija, ruta `/screen` | Jedan projekat, jedan deploy |
| Backend i baza | **Supabase** (Postgres, Realtime, Edge Functions) | Tabela uživo bez pisanja WebSocket servera, provera rezultata u Edge Function |
| Avioni uživo na glavnom ekranu | Supabase Realtime Broadcast | Pozicije 5 puta u sekundi, bez upisa u bazu |
| Hosting | Vercel ili Netlify | HTTPS automatski |
| QR kod | npm paket `qrcode` | |
| Deljeni kod | `track.json` i funkcija za računanje tokena iz putanje | Koriste ih i igra i Edge Function, da se rezultat računa isto |

Alternativa ako tim bolje zna backend: Node (Fastify) + socket.io + SQLite.

Ograničenja:
- Ukupna veličina aplikacije ispod oko 3 MB, jer je internet na sajmu nepouzdan.
- Server mora biti u oblaku na javnom HTTPS-u, da radi i preko mobilnih podataka.
- Testirati na iOS Safari i na starijim Android telefonima, posebno kontrole sa dva palca.

---

## 9. Model podataka

```sql
create table players (
  id         uuid primary key,         -- generise se na telefonu, cuva u localStorage
  nickname   text not null,
  agent      text not null,            -- 'claude-code', 'chatgpt', ...
  created_at timestamptz default now()
);

create table run_tickets (
  ticket     uuid primary key default gen_random_uuid(),
  player_id  uuid not null references players(id),
  plane_id   text not null,             -- model zaključan pri izdavanju dozvole vožnje
  issued_at  timestamptz default now(),
  used       boolean default false
);

create table runs (
  id            uuid primary key default gen_random_uuid(),
  player_id     uuid not null references players(id),
  agent         text not null,
  plane_id      text,                     -- model korišćen u ovoj vožnji; NULL za stare run-ove
  theme_id      text not null,         -- 'pycharm', 'intellij', ... (samo vizuelno)
  track_version int  not null,         -- verzija hardkodovane staze
  time_ms       int  not null,         -- vreme do cilja
  coins         int  not null,         -- broj tokena, izracunat na serveru
  score_ms      int  not null,         -- korigovano vreme: time_ms - coins * 500
  ghost         jsonb not null,        -- [t, z, x, y, ...]
  valid         boolean default true,
  created_at    timestamptz default now()
);

create index on runs (track_version, score_ms) where valid;
```

Pravila:
- Upit za tabelu **nikad ne vuče kolonu `ghost`**. Duh se dohvata posebno, samo za vožnju koja se pušta.
- Nadimak na tabeli dolazi iz `players`. Promena nadimka menja ga svuda.
- `track_version` se povećava ako se staza izmeni. Stare vožnje tada ne ulaze u tabelu i ne koriste se kao duhovi.

---

## 10. Tok podataka jedne partije

1. Telefon: registracija ili učitavanje igrača (`players`).
2. Telefon traži start: server vraća dozvolu vožnje, izabrani `plane_id`, verziju staze i duha (po pravilu iz 5.2).
3. Trka: snimanje pozicija, puštanje duha, slanje pozicije na Realtime kanal za glavni ekran.
4. Cilj: telefon šalje dozvolu, `time_ms`, snimak putanje, `agent` i `theme_id`; server kopira `plane_id` sa dozvole u run.
5. Edge Function proverava vožnju, računa tokene i rezultat, upisuje vožnju u `runs`, pa vraća mesto na tabeli i procenat.
6. Glavni ekran dobija promenu preko Realtime-a. Ako je vožnja u top 10, pušta animaciju.

---

## 11. Prioriteti (MVP prvo)

1. Igra: hardkodovana staza, mreža 3x3 sa dijagonalnim prelascima, džojstik i gas, prepreke, tokeni, boostovi, fiksni korak simulacije
2. Rezultat: vreme do cilja, tokeni, korigovano vreme
3. Tok na telefonu: nadimak, agent, staza, igra, rezultat, igraj ponovo
4. Backend: igrači, vožnje, tabela
5. Glavni ekran: QR kod i tabela uživo
6. Zaštita od varanja (dozvole vožnje, provera putanje, računanje tokena na serveru)
7. Duh: snimanje, puštanje, algoritam izbora
8. Procenat „bolji od X%“
9. Animacija za ulazak u top 10
10. Avioni uživo na glavnom ekranu
11. Ostale vizuelne teme (gradijenti) i boostovi agenata

Ako tim stane posle koraka 6, postoji igra koja radi. Sve posle toga podiže utisak.

---

## 12. Rečnik

| Pojam | Značenje |
|---|---|
| Agent / pilot | AI asistent koga igrač bira. Određuje logo aviona i početni boost |
| Staza | Hardkodovan raspored prepreka, tokena i boostova, isti za sve igrače |
| Vizuelna tema | Izgled staze u gradijentu jednog JetBrains IDE-a. Ne utiče na težinu |
| Mreža 3x3 | Devet pozicija (3 kolone × 3 nivoa) kroz koje se avion kreće, uključujući dijagonalne prelaske |
| Gas | Kontrola brzine aviona |
| Džojstik | Kontrola smera prelaska između polja mreže |
| Timetravel | Vreme prelaska aviona iz jednog polja mreže u drugo. Zavisi od gasa |
| Token (coin) | Predmet na stazi koji igrač skuplja. Poboljšava rezultat |
| Vreme do cilja | Vreme od starta do cilja |
| Korigovano vreme | Vreme do cilja umanjeno za vrednost skupljenih tokena. Po njemu se rangira |
| Duh (ghost) | Proziran avion koji ponavlja snimljenu vožnju drugog igrača |
| Vožnja (run) | Jedna odigrana partija, sa rezultatom i snimkom |
| Dozvola vožnje (run ticket) | Jednokratna dozvola koju server izdaje pre trke, služi za zaštitu od varanja |
| Glavni ekran | Veliki ekran na štandu sa tabelom, stazom uživo i QR kodom |
