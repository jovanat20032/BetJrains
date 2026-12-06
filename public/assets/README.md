# 3D assets

Models served from `/assets/` and loaded at runtime. Plane files are mapped to
agents in `src/assets/planeCatalog.ts`; pickup models in `src/assets/index.ts`;
biome props live in `biomes/` (see `biomes/README.md`).

Plane-selection previews (`*-preview.svg`) are generated from the matching GLB
meshes with `python scripts/generate_plane_previews.py`. They are static SVGs, so
the mobile agent cards do not need to load or render separate 3D scenes.

| File | Used for | File size |
| --- | --- | ---: |
| `claude_plane.glb` | Claude Code plane | 53,036 B |
| `chatgpt_spitfire_plane.glb` | ChatGPT plane (Spitfire) | 453,584 B |
| `github_copilot_concord.glb` | Copilot plane (Concord) | 206,532 B |
| `gemini_plane_boing.glb` | Gemini plane | 246,296 B |
| `junie_ufo.glb` | Junie plane (UFO) | 158,532 B |
| `magnet.glb` | `magnet` powerup | 9,608 B |
| `repair_kit.glb` | `repair-kit` powerup | 44,444 B |

Source and license of these files are not recorded here; confirm them before
publishing the models outside the event. The unused Poly Pizza test models
(`airship.glb`, `hot-air-balloon.glb`, CC BY 3.0) were removed.
