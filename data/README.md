# Authored publication corpus and source-only regression fixture

`demo` is original synthetic content for engineering qualification, **not an
official VPR test or a transcription of the photographed workbook**. No answer
keys, grading or pupil data are present. TSV+ follows the product's six-table
schema, with same-table Markdown/JSON sidecars. Empty TSV fields mean null;
sidecars override text fields. The API validates the whole corpus before ready.

The approved publication set is `rainbow`, `fog`, `snow`, `wind`, `ice`, `rain`,
`road`, `gas`: source passages6,7,9,10,11,12,14,15 from the stakeholder-selected
shared conversation, approved verbatim with authorship right to use (Plan0037/BQ4).
The original three paragraphs/15–16sentence numbering are preserved, without
padding. Each has eight non-graded practice questions using the seven existing
editors; these new exercise prompts are not official VPR questions. No reference
plans, answer keys, pupil records or scores are included.

`tools/import-publication.py` is a deterministic one-time source authoring import;
CI needs no Model checkout. `tools/publication/content-provenance.json` records
the exact eight source numbers, content hashes and sentence/paragraph counts.
`tools/filter-publication.py` removes only the source-only `demo` fixture from
the newly generated payload before the release manifest is built. Published
resources contain exactly the eight approved tests; source/regression tests still
exercise `demo` independently. The public UI links only to the approved set.
