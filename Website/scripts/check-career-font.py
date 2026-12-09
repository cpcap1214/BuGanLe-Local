"""Verify generated fonts and CSS without regenerating them or making requests."""
from pathlib import Path
import re

from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
source = TTFont(ROOT / 'public/fonts/resume/NotoSansTC.ttf')
original = source.getBestCmap()


def axes(font):
    return [(a.axisTag, a.minValue, a.defaultValue, a.maxValue) for a in font['fvar'].axes]


def variations(font):
    return {
        (selector, base): glyph
        for table in font['cmap'].tables if table.format == 14
        for selector, mappings in table.uvsDict.items()
        for base, glyph in mappings
    }


css = (ROOT / 'app/career-font.css').read_text()
covered = set()
sequences = set()
source_variations = variations(source)
assets = set()
for declaration in re.findall(r'@font-face\s*\{([^}]+)\}', css):
    filename = re.search(r"url\('/fonts/career/([^']+)'\)", declaration)[1]
    assert filename not in assets, f'Duplicate asset {filename}'
    assets.add(filename)
    points = set()
    for start, end in re.findall(r'U\+([0-9A-F]+)(?:-([0-9A-F]+))?', declaration):
        points.update(range(int(start, 16), int(end or start, 16) + 1))
    assert not covered.intersection(points), 'Overlapping unicode ranges'
    font = TTFont(ROOT / 'public/fonts/career' / filename)
    cmap = font.getBestCmap()
    assert set(cmap) == points, f'CSS/glyph mismatch in {filename}'
    assert axes(font) == axes(source), f'Weight axis changed in {filename}'
    assert 'font-display: swap' in declaration
    for point, glyph in cmap.items():
        assert font['hmtx'][glyph] == source['hmtx'][original[point]], f'Metrics changed: U+{point:X}'
    for key, glyph in variations(font).items():
        assert key not in sequences, 'Duplicate variation sequence'
        assert key in source_variations, 'Unexpected variation sequence'
        original_glyph = source_variations[key]
        assert (glyph is None) == (original_glyph is None), 'Variation sequence changed'
        if glyph:
            assert font['hmtx'][glyph] == source['hmtx'][original_glyph]
        sequences.add(key)
    font.close()
    covered.update(points)
assert assets == {path.name for path in (ROOT / 'public/fonts/career').glob('*.woff2')}
assert covered == set(original), 'Original character coverage was lost'
assert sequences == set(source_variations), 'Original variation sequences were lost'
resume_css = (ROOT / 'public/resume-layout.css').read_text()
resume_faces = re.findall(r'@font-face\s*\{[^}]+\}', resume_css.split('/* END generated')[0])
career_faces = re.findall(r'@font-face\s*\{[^}]+\}', css)
assert resume_faces == [f.replace("'Career Sans'", "'Resume Noto Sans TC'") for f in career_faces], \
    'resume-layout.css font block is stale; rerun scripts/subset-career-font.py'
assert 'NotoSansTC.ttf' not in resume_css, 'Resume CSS must not load the full TTF'
print(f'PASS: {len(assets)} subsets cover all {len(covered):,} codepoints and '
      f'{len(sequences)} variation sequences, with matching metrics and weight axes; resume CSS uses the same subsets.')
