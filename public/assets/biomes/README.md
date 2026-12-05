# Biome 3D Scenery Assets (`public/assets/biomes/`)

Ovde ubacuješ preuzete low-poly `.glb` modele za 4 bioma mape (pored postojećih letelica Osobe 2 u `public/assets/`).

Svaki fajl je **opcioni drop-in**:
- Ako fajl **ne postoji**, igra automatski koristi ugrađeni low-poly proceduralni model (bez grešaka u konzoli).
- Čim ubaciš `.glb` sa tačnim imenom iz tabele ispod, [`loadBiomePropModel`](../../../src/assets/biomes.ts) ga automatski učitava, **centrira na tlo (`min.y = 0`)** i **skalira na odgovarajuću visinu** — ne moraš ručno da podešavaš dimenzije u Blenderu!

## Drop-in imena fajlova

| Faza / Biom | Fajl u `public/assets/biomes/` | Ciljna visina | Preporučeni izvori (CC0 / CC-BY) |
| :--- | :--- | ---: | :--- |
| **0–500 m · Šuma** | `forest-tree-1.glb` | 11 u | [Kenney Nature Kit](https://kenney.nl/assets/nature-kit) (`tree_pineDefaultA.glb`) |
| **0–500 m · Šuma** | `forest-tree-2.glb` | 9.5 u | Kenney Nature Kit (`tree_oak.glb` / `tree_detailed.glb`) |
| **0–500 m · Šuma** | `forest-rock.glb` | 3.6 u | Kenney Nature Kit (`rock_largeA.glb`) |
| **500–1000 m · Pustinja** | `desert-cactus.glb` | 5.5 u | [Poly Pizza](https://poly.pizza) / Kenney (`cactus_tall.glb`) |
| **500–1000 m · Pustinja** | `desert-rock.glb` | 4.5 u | Kenney Nature / Survival Kit (`rock_tallA.glb`) |
| **500–1000 m · Pustinja** | `desert-mesa.glb` | 16 u | [Quaternius Low Poly Desert](https://quaternius.com) / Poly Pizza |
| **1000–1500 m · Planine** | `mountain-peak.glb` | 34 u | Kenney Nature / Quaternius Nature (`mountain` / `cliff`) |
| **1000–1500 m · Planine** | `mountain-rock.glb` | 7.5 u | Kenney Nature Kit (`cliff_largeRock.glb`) |
| **1500–2000 m · Grad** | `city-building-1.glb` | 30 u | [Kenney City Kit (Commercial)](https://kenney.nl/assets/city-kit-commercial) (`building-skyscraper-a.glb`) |
| **1500–2000 m · Grad** | `city-building-2.glb` | 42 u | Kenney City Kit Commercial (`building-skyscraper-c.glb`) |

## Saveti za performanse (< 3 MB ukupni bundle)
- Ciljaj **5–60 KB po `.glb` modelu** (sve zajedno ispod ~500 KB) i **< 1.500 trouglova** po modelu.
- Ne ubacuj ogromne teksture (ako model ima teksture, max 512×512).
- Za gradske nebodere (`city-building-1/2.glb`): proceduralni fallback već ima svetleće prozore + neonske krovove u boji izabrane JetBrains IDE teme — ako ubacuješ `.glb` zgrade, biraj tamne/moderne nebodere koji lepo stoje u noćnoj fazi.
- Ako koristiš CC-BY modele (npr. sa Poly Pizza), upiši autora i licencu u `public/assets/README.md`.
