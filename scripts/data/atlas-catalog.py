"""Tidies the labels of the Anatomical Atlas catalogue (web/sims/anatomical-atlas/catalog.json).

The catalogue lists, for every model file, the glTF nodes that are selectable parts and the collection each
belongs to. It was indexed from the node names of the Z-Anatomy and Human Reference Atlas models. This script
applies the corrections found when the atlas was moved into Simulatorium:

  * abbreviated working names of four cerebral sulci are replaced by their anatomical names;
  * names that Terminologia Anatomica writes in parentheses (inconstant structures) lose the parentheses,
    which read as a mistake on an exhibit label, and are marked "variable" instead;
  * stray and doubled spaces and a stray full stop are removed;
  * three vessels whose names were lost in the source files (they arrive as question marks) get a label that
    says where they are, and a note that the source model does not name them;
  * an editorial mark left in the name of a cardiac vein is replaced by its meaning.

Usage: python3 scripts/data/atlas-catalog.py <original catalog.json> <output catalog.json>
"""
import json
import re
import sys

RENAME = {
    'Lat_Fis-ant-Vertical': 'Anterior ascending ramus of lateral sulcus',
    'Lat_Fis-ant-Horizont': 'Anterior horizontal ramus of lateral sulcus',
    'Lat_Fis-post': 'Posterior ramus of lateral sulcus',
    'Sulcus interm_prim-Jensen': 'Primary intermediate sulcus (of Jensen)',
    "Inferior vein of left ventricle (//Posterior '')": 'Inferior (posterior) vein of left ventricle',
}
# names lost in the source models; the labels describe the position, which was checked against the neighbours
UNNAMED = {
    '?x': 'Nasal septal arterial branch',   # on the septum, between the anterior and posterior septal branches
    '????????': 'Cardiac vein',             # on the front of the heart, among the cardiac veins
}
UNNAMED_NOTE = 'The source model does not name this vessel. The label describes where it lies.'
SIDE = re.compile(r'^(.*?)( \((left|right)\))?$')


def tidy(name):
    name = re.sub(r'\s+', ' ', name).strip()
    if name in RENAME:
        return RENAME[name], False, None
    stem, side, _ = SIDE.match(name).groups()
    variable, note = False, None
    stem = stem.rstrip('.')
    if stem in RENAME:
        stem = RENAME[stem]
    if stem in UNNAMED:
        stem, note = UNNAMED[stem], UNNAMED_NOTE
    m = re.fullmatch(r'\((.+)\)', stem)
    if m and '(' not in m.group(1):
        stem, variable = m.group(1), True
    return stem + (side or ''), variable, note


def main(src, dst):
    catalog = json.load(open(src, encoding='utf-8'))
    changed = 0
    for rows in catalog.values():
        for row in rows:
            new, variable, note = tidy(row['name'])
            if new != row['name']:
                changed += 1
            row['name'] = new
            if variable:
                row['variable'] = True
            if note:
                row['note'] = note
    json.dump(catalog, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print(f'{changed} labels corrected')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
