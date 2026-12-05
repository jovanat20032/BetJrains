# Biome 3D Scenery Assets (`public/assets/biomes/`)

Aktivni 3D modeli za 4 faze mape (`0–500 m Šuma → 500–1000 m Pustinja → 1000–1500 m Planine → 1500–2000 m Grad`), ukupno **~930 KB (~0.91 MB)** — komotno unutar limita od 3 MB.

Svaki podfolder je izolovan sa sopstvenim teksturama (npr. `city/colormap.png`) i automatski se mapira preko [`src/assets/biomes.ts`](../../../src/assets/biomes.ts).

## Aktivni inventar modela

| Faza / Biom | Fajl u `public/assets/biomes/` | Veličina | Trouglovi | Izvor / Licenca |
| :--- | :--- | ---: | ---: | :--- |
| **0–500 m · Šuma** | `forest/tree_pineTallA.glb` | 7.0 KB | 78 | Kenney Nature Kit (CC0) |
| **0–500 m · Šuma** | `forest/tree_pineTallC.glb` | 7.9 KB | 98 | Kenney Nature Kit (CC0) |
| **0–500 m · Šuma** | `forest/tree_default_dark.glb` | 9.2 KB | 114 | Kenney Nature Kit (CC0) |
| **0–500 m · Šuma** | `forest/tree_fat_fall.glb` | 5.4 KB | 50 | Kenney Nature Kit (CC0) |
| **0–500 m · Šuma** | `forest/rock_largeF.glb` | 7.3 KB | 73 | Kenney Nature Kit (CC0) |
| **500–1000 m · Pustinja** | `desert/Desert Cactuses by Exceptional_3D - fj2aj4qSCS.glb` | 89.5 KB | 1,191 | Poly Pizza — Exceptional_3D (CC-BY; `Plane`/svetla se automatski uklanjaju pri učitavanju) |
| **500–1000 m · Pustinja** | `desert/Pyramid by Poly by Google - c-tEGK9e49p.glb` | 159.8 KB | 314 | Poly Pizza — Poly by Google (CC BY 3.0) |
| **500–1000 m · Pustinja** | *proceduralni `desert-mesa` + `desert-rock`* | 0 KB | — | Ugrađena low-poly geometrija u `biomeEnvironment.ts` |
| **1000–1500 m · Planine** | `mountains/Mountains by Quaternius - w9VBrh7Nz0.glb` | 150.8 KB | 2,008 | Quaternius / Poly Pizza (CC0) |
| **0–1500 m · Nebo (oblaci)** | `mountains/Cloud by Quaternius - F6DzCxDz6I.glb` | 27.0 KB | 480 | Quaternius / Poly Pizza (CC0; lebdi na `y = 16..30`) |
| **1500–2000 m · Grad** | `city/building-a.glb` | 106.4 KB | 1,252 | Kenney City Kit Commercial (CC0) |
| **1500–2000 m · Grad** | `city/building-b.glb` | 103.9 KB | 1,276 | Kenney City Kit Commercial (CC0) |
| **1500–2000 m · Grad** | `city/building-skyscraper-a.glb` | 108.7 KB | 1,292 | Kenney City Kit Commercial (CC0) |
| **1500–2000 m · Grad** | `city/building-skyscraper-b.glb` | 135.2 KB | 1,592 | Kenney City Kit Commercial (CC0) |
| **1500–2000 m · Grad** | `city/colormap.png` | 10.7 KB | — | Kenney City Kit Commercial paleta boja (CC0) |
