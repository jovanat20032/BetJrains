# Osoba 2: izgled, kontrole i staza

Pre početka pročitaj [PROJECT_CONTEXT.md](../PROJECT_CONTEXT.md) (odeljci 3, 4.3–4.5, 4.7, 4.8) i [00-interfejsi.md](../00-interfejsi.md).

## Tvoja uloga u jednoj rečenici
Tvoja oblast je sve što igrač vidi i dodiruje tokom trke, osim same simulacije: modeli, vizuelne teme, logoi agenata, džojstik i gas, HUD, i dizajn same staze.

## Tvoji folderi
- `src/assets/` (modeli, logoi agenata, `AGENTS`)
- `src/themes/` (`THEMES`, `AVAILABLE_THEMES`)
- `src/controls/` (džojstik, gas, tastatura)
- `src/hud/` (prikaz tokom trke)
- `src/dev/controls/` i `src/dev/track/` (tvoje probne stranice)
- `shared/track.json` (prava staza, dele je klijent i Deno Edge Functions)

Ne menjaš: `src/game`, `src/mobile`, `src/screen`, `src/api`, `supabase`.

## Šta isporučuješ
```ts
// src/controls/index.ts
export function createTouchControls(container: HTMLElement): InputSource;
export function createKeyboardInput(): InputSource;

// src/hud/index.ts
export function createHud(container: HTMLElement): { update(state: RaceState): void; destroy(): void };

// src/assets/index.ts
export function loadModel(name: ModelName): Promise<THREE.Object3D | null>;
export const AGENTS: Record<AgentId, AgentInfo>;

// src/themes/index.ts
export const THEMES: Partial<Record<ThemeId, Theme>>;
export const AVAILABLE_THEMES: Theme[];

// shared/track.json   (format: tip TrackData)
```

**U prvom satu** napravi stub verzije sa ispravnim potpisima: `loadModel` vraća `null`, `THEMES` i `AVAILABLE_THEMES` imaju jednu temu, `AGENTS` ima nazive bez logoa, `createTouchControls` vraća stalno `{ dx: 0, dy: 0, throttle: 0.5 }`. Tako osobe 1 i 3 odmah mogu da importuju tvoje fajlove.

## Šta koristiš od drugih
Možeš odmah da počneš, ništa ti ne treba od drugih. `RaceState` za HUD praviš od lažnih vrednosti na probnoj stranici. Za izgled staze ti ne treba igra: imaš svoj 2D pregled.

## Zadaci, po redu

### Faza 1 (do 40% vremena)

1. **Kontrole na dodir** (`/dev/controls`).
   - **Džojstik** dole levo, za levi palac. Daje 8 smerova + centar: `dx, dy ∈ {-1, 0, 1}`. Mrtva zona u sredini (oko 25% poluprečnika), a smer se određuje po uglu, u 8 isečaka od po 45°.
   - **Gas** dole desno, za desni palac. Predlog: vertikalni klizač (`throttle` od 0 do 1), ili dugme koje se drži (pritisnuto = 1, pušteno = 0). Probaj oba i izaberi ono što se lakše koristi.
   - Podrška za **dva prsta istovremeno** (multitouch preko `pointerId`). Ovo je najčešća greška, testiraj rano.
   - `touch-action: none`, bez selekcije teksta, bez zumiranja dvostrukim tapom.
   - Vizuelni odziv: ručica džojstika prati prst, klizač pokazuje nivo gasa.
   - `createKeyboardInput`: strelice (i kombinacije za dijagonale), Shift ili razmak za gas.
   - Na probnoj stranici ispiši trenutni `RaceInput` velikim slovima.

2. **HUD** (`/dev/controls`, ispod kontrola).
   - HTML sloj preko igre, ne na canvas-u.
   - Prikazuje: vreme trke, broj tokena, razliku u odnosu na duha (`ghostDeltaMs` — zelena ako je `< 0`, tj. igrač ispred; crvena ako je `> 0`, npr. „-0,8 s“), nivo gasa.
   - Odbrojavanje 3, 2, 1 preko celog ekrana kada je `phase === 'countdown'`.
   - Probna stranica ima klizače kojima ručno menjaš `RaceState`.

3. **Teme** (`THEMES`, `AVAILABLE_THEMES`). 4 teme za MVP: PyCharm (`pycharm`), IntelliJ IDEA (`intellij`), WebStorm (`webstorm`), GoLand (`goland`) (tip `ThemeId` podržava svih 8 JetBrains IDE tema za kasnije proširenje). Za svaku: 2–3 boje gradijenta, boja pozadine, boja za isticanje. Boje uzmi iz zvaničnih materijala JetBrains brenda.

4. **Staza** (`/dev/track` i `shared/track.json`).
   - Format je `TrackData` iz [00-interfejsi.md](../00-interfejsi.md): `{ track_version, length_z, min_possible_time_ms, objects }`, gde svaki objekat ima `{ id, type, z, col, level }`.
   - Napravi jednostavan **2D pregled odozgo**: 9 uskih kolona (3 kolone × 3 nivoa, grupisano po `level`), a `z` ide odozdo nagore. Objekti su obojene tačke. Dovoljno je da se JSON učita i prikaže. Editor sa klikom je bonus.
   - Dužina prave staze (`length_z`): oko **2200–2400 jedinica**, da bi i brza vožnja pri `SPEED_MAX = 60` trajala ciljanih 30–45 s (probna `shared/track.test.json` može biti kraća, ~1600, za brzo dev testiranje). Postavi i realan `min_possible_time_ms` za anti-cheat proveru.
   - Pravila dizajna:
     - Prvih 100 jedinica bez prepreka, da se igrač navikne.
     - Postoje bar dve vrste linija: **brza** (malo prepreka, malo tokena) i **bogata** (više tokena, ali traži više prelazaka, pa je bolja sa manje gasa).
     - Između dva objekta koji traže prelazak mora biti dovoljno mesta da prelazak bude moguć i pri punom gasu: `razmak > SPEED_MAX × TIMETRAVEL_MAX_MS / 1000`, tj. oko 24 jedinice uz početne konstante.
     - Nikad nijedan red bez izlaza: u svakom `z` bar jedno polje bez prepreke.
     - Tokeni u nizovima od 3–5, ne pojedinačno.
     - Boostovi retki, 3–5 na celoj stazi, po mogućstvu na težim mestima.
     - Težina raste prema kraju.
   - Objekti u JSON-u sortirani po `z` i svaki ima jedinstven `id`. Pri svakoj izmeni povećaj `track_version`.

### Faza 2

5. **Modeli** (low-poly, `.glb`, ukupno ispod 1 MB): avion, token, prepreka (bag), boost (prsten). Orijentacija: staza ide u `+z`, nos aviona ka `+z`, `+y` gore, raspon krila oko 2 jedinice. `loadModel` keširaj: svaki model se učitava jednom.
6. **Logoi agenata** (`AGENTS`): SVG ili mali PNG, uz kratak opis boosta za ekran izbora:
   - Claude Code: kratko ubrzanje na startu
   - ChatGPT: štit, prva prepreka ne usporava
   - GitHub Copilot: magnet za tokene (i iz susednih polja, `radius: 4.5`) prvih 5 s
   - Gemini: kraći timetravel prvih 5 s
   - JetBrains AI / Junie: biće određeno (za sada privremeno isto kao Claude Code)
7. **Logo agenta na avionu:** tekstura ili decal koja se lepi na model aviona (osoba 1 je postavlja, ti daješ funkciju ili teksturu).

### Faza 3
8. Zajedno sa osobom 1 podesi osećaj igre na pravim telefonima: veličinu džojstika, osetljivost, gas.
9. Vizuelni efekti po temi: boja traga iza aviona, boja tokena u skladu sa temom.
10. Ako ostane vremena: grafika za ekran izbora staze (kartice tema) za osobu 3.

## Gotovo je kada
- Džojstik i gas rade istovremeno sa dva palca na iPhone-u i Androidu.
- HUD je čitljiv na malom telefonu i ne prekriva avion.
- `shared/track.json` ima stazu od 30–45 s (validan `TrackData` sa `track_version`, `length_z`, `min_possible_time_ms` i `id` na objektima) sa izborom između brze i bogate linije.
- Svi modeli zajedno su ispod 1 MB.

## Usklađivanje sa drugima
- Sa osobom 1: orijentacija i veličina modela, osećaj kontrola.
- Sa osobom 3: kontrole i HUD osoba 3 postavlja na ekran igre, pa javi ako ti treba određeni raspored ili veličina kontejnera.
- Sa osobom 4: svaka nova verzija `shared/track.json` mora stići i na server (Edge Function je uvozi iz `shared/track.json` pri deploy-u). Javi kad promeniš `track_version`.
