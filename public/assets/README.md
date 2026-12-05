# Test 3D assets

The three sourced models are included for local visual testing. They are licensed
under Creative Commons Attribution 3.0 (CC BY 3.0); credit the listed creator
and link to the source when redistributing or publishing them.

Plane-selection previews are generated from the corresponding GLB meshes with
`python scripts/generate_plane_previews.py`. They are static SVGs, so the mobile
agent cards do not need to load or render separate 3D scenes.

| File | Model / creator | Source | License | Source triangles | File size |
| --- | --- | --- | --- | ---: | ---: |
| `airplane.glb` | Airplane — Poly by Google | [Poly Pizza](https://poly.pizza/m/8ciDd9k8wha) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | 1,292 | 236,520 B |
| `hot-air-balloon.glb` | Hot air balloon — Poly by Google | [Poly Pizza](https://poly.pizza/m/8azSIUgP0ow) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | 710 | 50,464 B |
| `airship.glb` | Airship — Poly by Google | [Poly Pizza](https://poly.pizza/m/cr7RPZ4RfGM) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | 2,988 | 240,604 B |
| `claude_lowpoly_plane_logo_wing.glb` | Claude-themed low-poly plane | GLB generator metadata: `Claude low-poly plane` | Source and license not recorded; verify before redistribution | 684 (generated) | 53,036 B |
| `webstorm-storm.glb` | Original procedural model based on the provided reference image | Original procedural geometry | Original project asset; no third-party model or textures | — | 156,068 B |
| `chatgpt-spitfire.glb` | Original ChatGPT-themed Spitfire with wing emblems | Original procedural geometry | Original project asset; no third-party model or textures | 3,440 (generated) | 70,740 B |
| `chatgpt-violet-spitfire.glb` | Original charcoal-and-violet Spitfire based on the provided reference image | Original procedural geometry | Original project asset; no third-party model or textures | 8,580 (generated) | 243,924 B |

The three Poly Pizza model files are included unchanged. Their source triangle
counts are those shown on the Poly Pizza model pages. The WebStorm storm and
ChatGPT Spitfire models are original procedural geometry. The green Spitfire has
a volumetric elliptical wing, three-bladed propeller, and stylized ChatGPT mark
on each wing. The violet Spitfire has a dark faceted finish, purple accents, and
geometric ChatGPT emblems on its wings, fuselage, and tail. Neither uses external
models or textures.