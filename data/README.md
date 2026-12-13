# Authored publication corpus and source-only regression fixture

`demo` is original synthetic content for engineering qualification, **not an
official VPR test or a transcription of the photographed workbook**. No answer
keys or pupil data are present in that fixture. TSV+ follows the product's six-table
schema, with same-table Markdown/JSON sidecars. Empty TSV fields mean null;
sidecars override text fields. The API validates the whole corpus before ready.

The approved publication set is `rainbow`, `fog`, `snow`, `wind`, `ice`, `rain`,
`road`, `gas`: source passages6,7,9,10,11,12,14,15 from the stakeholder-selected
shared conversation, approved verbatim with authorship right to use (Plan0037/BQ4).
The original three paragraphs/15–16sentence numbering are preserved, without
padding. Each now has twelve section-based authored practice tasks. Private
validation/scoring is admitted and evaluated only by the backend; GET presentation
contains neither answer keys nor grading algorithms. These exercises are not
official VPR questions. No workbook passage, pupil record or saved score is included.

`tools/import-publication.py` is the historical one-time passage/practice import;
`tools/author-section-corpus.py --check` verifies the superseding twelve-template
source authoring without writing. `--write` regenerates its exact task sidecars
and table bindings while preserving original passages, demo, refs and samples.
`tools/publication/section-provenance.json` records the task authoring boundary;
CI needs no Model checkout. `tools/publication/content-provenance.json` records
the exact eight source numbers, content hashes and sentence/paragraph counts.
`tools/filter-publication.py` removes only the source-only `demo` fixture from
the newly generated payload before the release manifest is built. Published
resources contain exactly the eight approved tests; source/regression tests still
exercise `demo` independently. The public UI links only to the approved set.
