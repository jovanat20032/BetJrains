# Biome 3D Scenery Assets (`public/assets/biomes/`)

Svaki biom ima svoj **potpuno izolovan podfolder** u koji ubacuješ i `.glb` modele i texture pack PNG tog kita (tako različiti asset kitovi nikad ne mešaju teksture):

```text
public/assets/biomes/
├── forest/               # Faza 1 (0–500 m)
│   ├── variation-a.png   # ili colormap.png / texture.png (texture pack za ovaj biom)
│   ├── tree-1.glb
│   ├── tree-2.glb
│   └── rock.glb
├── desert/               # Faza 2 (500–1000 m)
│   ├── variation-a.png   # npr. Kenney Survival Kit paleta
│   ├── cactus.glb
│   ├── rock.glb
│   └── mesa.glb
├── mountains/            # Faza 3 (1000–1500 m)
│   ├── colormap.png      # texture pack za planinski kit (ako ga koristi)
│   ├── peak.glb
│   └── rock.glb
└── city/                 # Faza 4 (1500–2000 m)
    ├── colormap.png      # npr. Kenney City Kit paleta
    ├── building-1.glb
    └── building-2.glb
```

### Kako radi učitavanje tekstura po biomu
- Za svaki biom [`loadBiomePropModel`](../../../src/assets/biomes.ts) traži texture atlas **isključivo u podfolderu tog bioma** (redom: `variation-a.png`, `colormap.png`, `texture.png`, `palette.png`).
- Ako `.glb` eksterno referencira `Textures/<ime>.png`, loader automatski preusmerava na `/assets/biomes/<biom>/<ime>.png` — ne moraš da praviš dodatni `Textures/` podfolder.
- Ako `.glb` već ima ugrađenu teksturu ili sopstvene boje materijala (kao Kenney Nature Kit), one ostaju netaknute.
- Ako fajl još ne postoji, igra bez grešaka koristi ugrađeni proceduralni low-poly fallback.
- Svaki ubačeni `.glb` se automatski **centrira na tlo (`min.y = 0`)** i **skalira na ciljnu visinu**.

## Drop-in tabela fajlova

| Faza / Biom | Putanja u `public/assets/biomes/` | Ciljna visina | Preporučeni izvori (CC0 / CC-BY) |
| :--- | :--- | ---: | :--- |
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

*(Podržani su i duži nazivi kao fallback, npr. `forest/forest-tree-1.glb`.)*

## Saveti za performanse (< 3 MB ukupni bundle)
- Ciljaj **5–60 KB po `.glb` modelu** (sve zajedno ispod ~500 KB) i **< 1.500 trouglova** po modelu.
- Texture PNG palete drži male (obično su 2–30 KB kod Kenney kitova).
- Ako koristiš CC-BY modele (npr. sa Poly Pizza), upiši autora i licencu u `public/assets/README.md`.
