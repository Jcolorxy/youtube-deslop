#!/usr/bin/env python3
"""Build dist/chromium, dist/firefox and a zip of each. Needs Pillow for the icons.

Usage: build.py [output folder]. A test build elsewhere leaves an installed copy in dist alone.
"""
import json, shutil, sys, zipfile
from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parent
src = root / 'src'
dist = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root / 'dist'


def icon(size):
    k = 8
    im = Image.new('RGBA', (size * k, size * k))
    d, u = ImageDraw.Draw(im), size * k / 48
    d.rounded_rectangle([2 * u, 8 * u, 46 * u, 40 * u], 9 * u, fill='#b3261e')
    d.polygon([(19 * u, 16 * u), (19 * u, 32 * u), (33 * u, 24 * u)], fill='white')
    d.line([(8 * u, 42 * u), (40 * u, 6 * u)], fill='#1b1b1b', width=int(8 * u))
    d.line([(8 * u, 42 * u), (40 * u, 6 * u)], fill='white', width=int(4 * u))
    return im.resize((size, size), Image.LANCZOS)


base = json.loads((src / 'manifest.json').read_text())
for name in ('chromium', 'firefox'):
    out = dist / name
    out.mkdir(parents=True, exist_ok=True)
    for f in src.iterdir():
        if f.name != 'manifest.json':
            shutil.copy2(f, out / f.name)
    for s in (48, 128):
        icon(s).save(out / f'icon{s}.png')
    m = dict(base)
    if name == 'chromium':
        m['minimum_chrome_version'] = '120'
        m['background'] = {'service_worker': 'background.js'}
    else:
        m['background'] = {'scripts': ['core.js', 'background.js']}
        m['browser_specific_settings'] = {
            'gecko': {'id': 'youtube-deslop@jcolorxy.com', 'strict_min_version': '142.0',
                      'data_collection_permissions': {'required': ['none']}},
            'gecko_android': {'strict_min_version': '142.0'},
        }
    (out / 'manifest.json').write_text(json.dumps(m, indent=2))
    with zipfile.ZipFile(dist / f'youtube-deslop-{name}-{base["version"]}.zip', 'w', zipfile.ZIP_DEFLATED) as z:
        for f in sorted(out.iterdir()):
            z.write(f, f.name)
    print('built', out)
