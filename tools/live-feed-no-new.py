#!/usr/bin/env python3
"""Live Feed tab: the NEW badge removed (Shaka, 2026-12-19: "its not new anymore").

The v2 tab row on every page: index.html (DashHeaderV2's tab), h2-header.jsx (calculators + portfolio; ?v= bumped on
both pages so browsers fetch the new file) and charts.html's static twin. The `.h2-new` CSS in h2.css stays (unused).
The classic header's Live Feed pills are left alone: that branch is not rendered under HEADER_DESIGN='v2', and taking
their Tailwind classes out would change tw.css.

Run from the repo root:  python3 tools/live-feed-no-new.py   (idempotent: a second run prints 0 edit(s))
"""
import sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
edits = 0


def rep(name, old, new):
    global edits
    p = ROOT / name
    s = p.read_text(encoding='utf-8')
    if new in s and old not in s:
        return
    if s.count(old) != 1:
        sys.exit(f'{name}: anchor found {s.count(old)} times (want 1): {old[:70]!r}')
    p.write_text(s.replace(old, new), encoding='utf-8')
    edits += 1


rep('index.html',
    '''className="h2-tab">Live Feed<span className="h2-new">NEW</span></button>''',
    '''className="h2-tab">Live Feed</button>''')
rep('h2-header.jsx',
    "['feed','Live Feed','NEW']",
    "['feed','Live Feed']")
rep('charts.html',
    '''class="h2-tab">Live Feed<span class="h2-new">NEW</span></a>''',
    '''class="h2-tab">Live Feed</a>''')
for page in ('calculators.html', 'portfolio.html'):
    rep(page, 'src="h2-header.jsx?v=4"', 'src="h2-header.jsx?v=5"')

print(f'{edits} edit(s)')
