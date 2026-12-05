# Biome 3D Scenery Assets (`public/assets/biomes/`)

Ovde ubacuješ preuzete low-poly `.glb` modele organizovane po biomima, zajedno sa deljenom paletom boja `variation-a.png` za Kenney Survival Kit modele.

```text
public/assets/biomes/
├── variation-a.png       # Paleta boja (Kenney Survival Kit) — automatski se lepi na UV modele bez ugrađene teksture
├── forest/               # Faza 1 (0–500 m)
│   ├── tree-1.glb
│   ├── tree-2.glb
│   └── rock.glb
├── desert/               # Faza 2 (500–1000 m)
│   ├── cactus.glb
│   ├── rock.glb
│   └── mesa.glb
├── mountains/            # Faza 3 (1000–1500 m)
│   ├── peak.glb
│   └── rock.glb
└── city/                 # Faza 4 (1500–2000 m)
    ├── building-1.glb
    └── building-2.glb
```

Svaki fajl je **opcioni drop-in**:
- Ako fajl **ne postoji**, igra automatski koristi ugrađeni low-poly proceduralni model (bez grešaka u konzoli).
- Čim ubaciš `.glb` u odgovarajući podfolder, [`loadBiomePropModel`](../../../src/assets/biomes.ts) ga automatski učitava, **primenjuje `variation-a.png`** (ako model nema svoju ugrađenu teksturu ili ga referencira kao `Textures/variation-a.png`), **centrira na tlo (`min.y = 0`)** i **skalira na odgovarajuću visinu**.

## Drop-in tabela fajlova

| Faza / Biom | Putanja u `public/assets/biomes/` | Ciljna visina | Preporučeni izvori (CC0 / CC-BY) |
| :--- | :--- | ---: | :--- |
| **Paleta boja** | `variation-a.png` | — | Kenney Survival Kit (`Textures/variation-a.png`) |
| **0–500 m · Šuma** | `forest/tree-1.glb` | 11 u | [Kenney Nature Kit](https://kenney.nl/assets/nature-kit) (`tree_pineDefaultA.glb`) |
| **0–500 m · Šuma** | `forest/tree-2.glb` | 9.5 u | Kenney Nature Kit (`tree_oak.glb` / `tree_detailed.glb`) |
| **0–500 m · Šuma** | `forest/rock.glb` | 3.6 u | Kenney Nature / Survival Kit (`rock_largeA.glb`) |
| **500–1000 m · Pustinja** | `desert/cactus.glb` | 5.5 u | [Poly Pizza](https://poly.pizza) / Kenney (`cactus_tall.glb`) |
| **500–1000 m · Pustinja** | `desert/rock.glb` | 4.5 u | Kenney Survival / Nature Kit (`rock_tallA.glb`) |
| **500–1000 m · Pustinja** | `desert/mesa.glb` | 16 u | [Quaternius Low Poly Desert](https://quaternius.com) / Poly Pizza |
| **1000–1500 m · Planine** | `mountains/peak.glb` | 34 u | Kenney Nature / Quaternius Nature (`mountain` / `cliff`) |
| **1000–1500 m · Planine** | `mountains/rock.glb` | 7.5 u | Kenney Nature Kit (`cliff_largeRock.glb`) |
| **1500–2000 m · Grad** | `city/building-1.glb` | 30 u | [Kenney City Kit (Commercial)](https://kenney.nl/assets/city-kit-commercial) (`building-skyscraper-a.glb`) |
| **1500–2000 m · Grad** | `city/building-2.glb` | 42 u | Kenney City Kit Commercial (`building-skyscraper-c.glb`) |

*(Podržani su i duži nazivi kao fallback, npr. `forest/forest-tree-1.glb`, ali su kraći nazivi iznad preporučeni.)*

## Saveti za performanse (< 3 MB ukupni bundle)
- Ciljaj **5–60 KB po `.glb` modelu** (sve zajedno ispod ~500 KB) i **< 1.500 trouglova** po modelu.
- `variation-a.png` je mali palette atlas — drži ga ispod ~100 KB (ili ga kompresuj ako je veći).
- Za gradske nebodere (`city/building-1.glb`, `city/building-2.glb`): proceduralni fallback već ima svetleće prozore + neonske krovove u boji izabrane JetBrains IDE teme.
- Ako koristiš CC-BY modele (npr. sa Poly Pizza), upiši autora i licencu u `public/assets/README.md`.
