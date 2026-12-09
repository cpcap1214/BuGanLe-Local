Browser subsets of the Noto Sans TC variable font in `../resume/NotoSansTC.ttf`.
Licensed under SIL Open Font License 1.1; see `../resume/OFL-NotoSansTC.txt`.
The same files back two CSS families: `Career Sans` (`app/career-font.css`) and
`Resume Noto Sans TC` (the generated block at the top of
`public/resume-layout.css`, used by the resume preview and the PDF service).
The original TTF is kept only as the subsetting source.

Regenerate from `Website/` with Python and `fonttools[woff]==4.57.0` installed:

```sh
python scripts/subset-career-font.py
python scripts/check-career-font.py
```

The `ui-*.woff2` file covers Latin-1 and characters found in the website's
TypeScript/TSX sources. Remaining codepoints are partitioned into subsets of
at most 512 codepoints. Both generated CSS outputs use disjoint
`unicode-range` declarations so browsers request only fonts needed by rendered
text. All subsets retain the variable weight axis and use `font-display: swap`.
No font preload forces unused glyphs to download.

New UI copy still renders using the other subsets; rerun the generator when
updating UI text to keep the common subset useful. Generated fonts are committed,
so Python and fonttools are not required for normal website builds.
