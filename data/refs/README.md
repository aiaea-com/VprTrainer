# Source references

This directory records source material for question-bank analysis. References
are not approved publication resources or answer keys. Keeping a reference here
does not establish authorship, reuse rights or official VPR status.

- [Russian language, Variant 1, pages 40–43](russian/variant-1/source.md):
  transcription of two workbook photographs supplied by the stakeholder in
  Plan0039 on 2026-12-03. Includes the passage, tasks 1–12 and a description of
  the task 8 diagram. Original image bytes are not stored here; the photographs
  were available visually in the chat, not as local image files.

- [Task representation map](russian/variant-1/map.md): mapping of all twelve source
  tasks to the existing application editors. There is one shared reading context
  in [context-1.md](russian/variant-1/context-1.md), with no JSON copy, and twelve
  separate `task-n.json` records; the containing folder identifies
  the variant, so filenames do not repeat it. All task JSON files keep only model
  data, with conventions/provenance/explanations in their maps. The original `task-1.md`–`task-12.md`
  descriptions are retained for later refactoring. Each `task-n.map.md` traces
  the original Markdown to model fields, editor/work state and adaptations.
  All twelve are target models without a task-level type. In ordered sections,
  strings are shorthand paragraphs; model sections have a type controlling
  presentation, allowed answer formats and semantics. Type-specific arguments
  (text, options, prefix, parts, source) are direct section fields: there is no
  presenter wrapper. Supplied validation makes a section a question without a
  separate question marker. Task 1 has four ru-word sections whose editor
  functions follow validation aspects. The validation object holds the expected
  value, accent, words or pairs, separate from pupil input. Tasks 3–7 and 11–12 use selection dictionaries;
  prefixes are retained. No free-text section remains; tasks 2 and 8 use
  text-input with accepted-word lists, distinct from display-only string
  paragraphs in sections. Task 8 also has a wordless parts diagram
  without validation. Task 10 uses generic word-pairs with component1/component2;
  task 11 uses selection of all correct word-option keys, while task 9 retains
  provisional noun-analysis. Pair comparison, interactive parts and
  grammar details remain in their maps. This is not yet a runtime/API implementation. JSON objects and
  arrays of objects use indented multiline formatting; only simple scalar arrays
  may stay on one line.
  These are review records, not runtime resources or canonical TSV+ sidecars.

- [Authored task 1 sample](../samples/russian/variant-1/task-1.json) and
  [sample map](../samples/russian/variant-1/task-1.map.md): four longest distinct
  word forms from the same variant's passage, as a standalone accent exercise
  preparing pupils for reading. The reference original remains unchanged;
  permitted variations are recorded in its task map.
- [Composing principles](../samples/russian/composing.md): agreed authoring
  approaches for tasks 1–12, including pre-reading vocabulary and six phonetic
  conditions. [Task 2 samples](../samples/russian/variant-1/task-2.map.md) use
  six-word sentences and one keyboard-entered answer.
- [Task 3 sample](../samples/russian/variant-1/task-3.json) and
  [sample map](../samples/russian/variant-1/task-3.map.md): shortened instruction,
  one correct main idea and three incorrect options; original refs unchanged.
- [Task 4 sample](../samples/russian/variant-1/task-4.json) and
  [sample map](../samples/russian/variant-1/task-4.map.md): three plan-point selects,
  each with one correct and two text-related incorrect options, all 3–5 words.
- [Task 5 sample](../samples/russian/variant-1/task-5.json) and
  [sample map](../samples/russian/variant-1/task-5.map.md): exact «Выбери вопрос»
  wording and three text-related questions: one valid, two with premises
  contradicting the passage; original refs unchanged.
- [Task 6 sample](../samples/russian/variant-1/task-6.json) and
  [sample map](../samples/russian/variant-1/task-6.map.md): a polysemous word in
  a local sentence («Он был грозой морей»), selecting its contextual meaning
  rather than another genuine meaning. Reference originals remain unchanged.
- [Task 7 sample](../samples/russian/variant-1/task-7.json) and
  [sample map](../samples/russian/variant-1/task-7.map.md): synonyms for different
  meanings of a polysemous word, with one matching the sentence's meaning.
  Original references remain unchanged.
- [Task 8 sample](../samples/russian/variant-1/task-8.json) and
  [sample map](../samples/russian/variant-1/task-8.map.md): display-only morpheme
  diagram and a typed word answer; the sentence includes structurally different
  words to distinguish by suffix/prefix count or suffix versus ending.
- [Task 9 sample](../samples/russian/variant-1/task-9.json) and
  [sample map](../samples/russian/variant-1/task-9.map.md): string-collection followed
  by multipart noun analysis. Word and string-collection share the same validation
  words but require one-of versus full unordered matching; grammar uses when/then.
  Verb-specific fields remain open; this is not a delivered parser/editor contract.
- [Task 10 sample](../samples/russian/variant-1/task-10.json) and
  [sample map](../samples/russian/variant-1/task-10.map.md): the same string-collection
  input, but validation strings are adjective–noun combinations. Commas/semicolons
  delimit items; outer whitespace is trimmed and internal runs become one space.
  Multipart then uses plain string input and three selects for number, gender
  (including «нет») and case, with word-dependent when/then rules.
  Its sentence may vary but must contain at least two adjective–noun pairs.
- [Task 11 sample](../samples/russian/variant-1/task-11.json) and
  [sample map](../samples/russian/variant-1/task-11.map.md): string-collection of
  all verbs, using a sentence with at least two verbs. Original refs remain unchanged.
- [Task 12 sample](../samples/russian/variant-1/task-12.json) and
  [sample map](../samples/russian/variant-1/task-12.map.md): «Подумай и выбери»,
  one suitable situation and two topic-unrelated distractors. All twelve task
  templates/samples are recorded; task 9's verb-analysis variant remains deferred.
