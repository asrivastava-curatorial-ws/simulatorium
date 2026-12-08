## How to use the atlas

- **Choose a collection**, then drag to turn the model. Pinch, or use the mouse wheel, to zoom; drag with two fingers (or the right mouse button) to move it.
- **Tap a structure** to see its name. *Focus* frames it, *Isolate* shows it alone, *Hide* removes it so that you can see what lies beneath, and *Clear* lets go of it.
- **Fade the rest** (in the side panel) makes everything else translucent while a structure is selected, which shows where a deep structure sits in the body.
- **Find a structure** by typing part of its name. Hidden structures stay in the list, struck through; tap one to bring it back.
- **Reset view** shows the whole collection again, including anything you hid.
- In a headset, choose **Enter VR**: point a controller at a structure and press the trigger. The panel in front of you changes collection, turns the model and isolates the selection.

## What the models are

The whole-body collections show one adult male reference body: **Z-Anatomy**, an open atlas derived from **BodyParts3D** (Database Center for Life Science, Japan), whose surfaces were segmented from a whole-body MRI data set and refined by anatomists. Left and right are the body's own left and right, so the body's left is on your right when it faces you.

The female reproductive organs, mammary glands, spleen, thymus, palatine tonsils and the lymph node are organ models of the **Human Reference Atlas** (HuBMAP), each kept in its own coordinate frame and at its own scale. The **bone specimens** are photogrammetry scans, with their photographic surfaces, of the left humerus, ulna, femur and tibia of one individual of the Athens modern reference skeletal collection.

Colours are a display convention that tells tissues apart (arteries red, veins blue, nerves yellow); they are not the colours of living tissue. Only the bone specimens carry photographs.

## Limits you should know

- These are **surface models**. There is no CT or MRI slicing, no microscopic structure and no measurement tool.
- Three small vessels have no name in the source models; their labels describe their position and say that the name is missing.
- One body cannot show human variation. Structures that are absent in some people are marked *an anatomical variation* when selected.
- The source atlas does not model every organ: in the digestive collection the ileum, caecum and rectum are missing, and peripheral lymph vessels are represented by a single node with its vessels.
- Counts on the collection cards are labelled model parts, not counts of distinct bones or organs (a bone may be divided into several labelled parts).
- The atlas is for learning and exhibition. It is not a tool for diagnosis or for planning treatment.

## Changes from Anatomical Atlas 1.1

- Thirty-five labels were corrected: working abbreviations of four cerebral sulci now carry their anatomical names, bracketed names of inconstant structures read normally and are flagged as variations, an editorial mark in the name of a cardiac vein is resolved, and stray spaces and full stops are gone.
- Three vessels arrive from the source models with their names lost (as question marks). They used to appear in the list as “????????” and “?x”. They now carry a label that describes where they lie — a cardiac vein on the front of the heart and a small artery on each side of the nasal septum — with a note saying so.
- *Hide* and *Fade the rest* are new, so deep structures can be reached without isolating them from their surroundings.
- Model files are released from memory when you move between collections, so the atlas can run all day on a headset or a small kiosk computer.
- The viewer no longer keeps a copy of every frame for screenshots, which roughly halves the graphics work per frame on integrated graphics.

## Sources and credits

- **Z-Anatomy** — Gauthier Kervyn, Marcin Zielinski and contributors. https://github.com/Z-Anatomy/Models-of-human-anatomy — CC BY-SA 4.0.
- **BodyParts3D** — © The Database Center for Life Science, licensed under CC BY-SA 2.1 Japan. Mitsuhashi N. et al., *BodyParts3D: 3D structure database for anatomical concepts*, Nucleic Acids Research 37 (2009) D782–D785, doi:10.1093/nar/gkn613.
- Converted model files from ArianArsenal/anatomy-explorer (commit 8375d6c), redistributed unchanged under CC BY-SA 4.0.
- **Human Reference Atlas** 3D reference organs — HuBMAP Consortium, CC BY 4.0. Creators, reviewers and source addresses for each organ are in `licenses/hra/` and `licenses/hra-sources.json`.
- **Bone specimens** — Bertsatos A., Garoufi N., Athanasopoulou K., Chovalopoulou M.-E., *Human Long Bone Dataset for csg-toolkit* (2022), National and Kapodistrian University of Athens, doi:10.5281/zenodo.6614647 — CC BY 4.0. Meshes were decimated, turned to their principal axes and arranged on a tray; the tray does not show the bones' positions in the body.
- Collection plates were rendered from these models and carry the same licences.

The full attribution text, the licence texts and the SHA-256 fingerprints of every model file are in the `licenses` folder of this simulation.
