# Credits and licences

**Simulatorium** is free software under the MIT licence. © 2026 Abhisht Srivastava. The text is in `licenses/Simulatorium-MIT.txt` of the app folder, and the source is at https://github.com/asrivastava-curatorial-ws/simulatorium.

Every simulation has a **Science and sources** page that names the books, papers and standards its model is built on. This page lists the software, fonts, models and data that are shipped inside the app.

## Software

| Part | Authors | Licence | Text in the app folder |
| --- | --- | --- | --- |
| three.js 0.187, with its add-ons (OrbitControls, GLTFLoader and others) | three.js authors | MIT | `vendor/three/LICENSE` |
| meshoptimizer decoder (inside the three.js add-ons) | Arseny Kapoulkine | MIT | `vendor/three/addons/libs/meshopt_decoder.module.js` |
| Astronomy Engine 2.1.19 | Don Cross | MIT | `vendor/astronomy/LICENSE` |
| fflate 0.8.4 | Arjun Barrett | MIT | `vendor/fflate/LICENSE` |
| es-module-lexer 3.0.5 | Guy Bedford | MIT | `vendor/es-module-lexer/LICENSE` |
| Tauri 2 and the Rust crates of the desktop and Android apps | Tauri Programme within the Commons Conservancy, and the crates' authors | MIT or Apache-2.0 | listed by `cargo tree` in the source |

The desktop and Android apps show their pages with the web view of the operating system (WebView2 on Windows, WebKitGTK on Linux, Android System WebView); it is not part of Simulatorium.

## Fonts

| Font | Authors | Licence | Text |
| --- | --- | --- | --- |
| Gelasio | The Gelasio Project Authors (Sorkin Type) | SIL Open Font License 1.1 | `vendor/fonts/Gelasio-OFL.txt` |
| JetBrains Mono | The JetBrains Mono Project Authors | SIL Open Font License 1.1 | `vendor/fonts/JetBrainsMono-OFL.txt` |

## Anatomical Atlas

The models keep the licences of their sources. The full attribution, the licence texts and the SHA-256 fingerprint of every model file are in `sims/anatomical-atlas/licenses/`.

- **Z-Anatomy**, by Gauthier Kervyn, Marcin Zielinski and contributors: the whole-body reference (skeleton, muscles, organs, arteries, veins, nerves, skin). CC BY-SA 4.0. https://github.com/Z-Anatomy/Models-of-human-anatomy
- **BodyParts3D**, © The Database Center for Life Science, CC BY-SA 2.1 Japan, from which Z-Anatomy derives. Mitsuhashi N. et al., Nucleic Acids Research 37 (2009), doi:10.1093/nar/gkn613.
- The converted model files come unchanged from ArianArsenal/anatomy-explorer (commit 8375d6c), CC BY-SA 4.0.
- **Human Reference Atlas** 3D reference organs (female reproductive organs, mammary glands, spleen, thymus, palatine tonsils, mesenteric lymph node), HuBMAP Consortium, CC BY 4.0. Creators and reviewers of each organ are in `sims/anatomical-atlas/licenses/hra/`.
- **Bone specimens**: Bertsatos A., Garoufi N., Athanasopoulou K., Chovalopoulou M.-E., *Human Long Bone Dataset for csg-toolkit* (2022), National and Kapodistrian University of Athens, doi:10.5281/zenodo.6614647, CC BY 4.0. The meshes were decimated, turned to their principal axes and arranged on a tray.
- The pictures on the atlas's cards were rendered from these models and carry the same licences.

Because the whole-body models are CC BY-SA, a changed version of those model files must be shared under the same licence. This does not extend to the program or to the other simulations.

## Planetarium

- Star positions, magnitudes and colours: E. Anderson, C. Francis, *XHIP: An extended Hipparcos compilation* (2012).
- Star names, constellation figures and names, the outline of the Milky Way (J. R. Vieira) and the Messier objects (H. Frommert, SEDS), as compiled for **d3-celestial** by Olaf Frohn, BSD 3-Clause licence. Text: `sims/planetarium/data/LICENSE-d3-celestial.txt`.
- Positions of the Sun, Moon and planets, rising and setting times: Astronomy Engine (above).

## Data in the engineering simulations

- **Thermodynamic properties of gases** (rocket engine, car engine): NASA seven-coefficient polynomials, B. J. McBride, S. Gordon, M. A. Reno, NASA TM-4513 (1993), a work of the United States Government, as distributed with Cantera (`nasa_gas.yaml`; Cantera is under the BSD 3-Clause licence).
- **Water and steam**: the saturation equations of the IAPWS Industrial Formulation 1997, and steam-table values on the saturation line.
- **Air**: the U.S. Standard Atmosphere, 1976.
- Plant and engine figures (reactor designs, hydroelectric stations, heavy-water processes, aircraft and engine data) come from the published sources named on each simulation's Science and sources page. They are facts, used with attribution; no drawings or text of those sources are reproduced.

## The computing simulators

The Git, Docker, Kubernetes and Database simulators are models written for Simulatorium. They contain no code from Git, Docker, Kubernetes, PostgreSQL or any other product; they imitate the behaviour that those projects document. Git is a trademark of Software Freedom Conservancy, Docker of Docker, Inc., Kubernetes of The Linux Foundation, and PostgreSQL of the PostgreSQL Community Association of Canada. Simulatorium is not affiliated with or endorsed by them.

## Design

The look of the app (dark plates, warm gold, Gelasio headings) follows the Anatomical Atlas by the same author.

## Your simulations

Packs that you add are the work of their authors and carry the licences their authors chose; each pack shows its author and licence on its page.
