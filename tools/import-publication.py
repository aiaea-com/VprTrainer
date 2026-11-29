"""One-time deterministic authoring import; not a runtime or CI Model dependency."""
import csv
import hashlib
import io
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[1]
SELECTED = [6, 7, 9, 10, 11, 12, 14, 15]
IDS = ['rainbow', 'fog', 'snow', 'wind', 'ice', 'rain', 'road', 'gas']
WORDS = [['радуга', 'вода', 'капля'], ['туман', 'вода', 'земля'], ['снежинка', 'мороз', 'зима'],
         ['ветер', 'воздух', 'земля'], ['зима', 'озеро', 'вода'], ['дождик', 'дорога', 'вода'],
         ['дорога', 'пешеход', 'машина'], ['газовый', 'квартира', 'опасность']]
PHONETICS = ['Дождь, радуга, вода.', 'Тень, туман, вода.', 'Снег, день, зима.', 'Ветер, день, гора.',
             'Лёд, день, зима.', 'Дождь, дорога, вода.', 'Путь, дорога, гора.', 'Газ, огонь, вода.']
MORPHEMES = ['солнечный', 'маленькие', 'Снежный', 'воздушных', 'зимнем', 'скользкими', 'дорожного', 'специалистов']


def field(value):
    return '' if value is None else '"' + str(value).replace('"', '""') + '"'


def record(values):
    return '\t'.join(field(v) for v in values) + '\n'


def main():
    assert len(sys.argv) == 2
    source = Path(sys.argv[1]).read_text(encoding='utf-8')
    matches = list(re.finditer(r'^## Текст (\d+)\. (.+)$', source, re.M))
    assert len(matches) == 15
    blocks = {int(m[1]): (m[2], source[m.end():matches[i+1].start() if i+1 < len(matches) else len(source)]) for i, m in enumerate(matches)}
    rows = {name: [] for name in ['tests', 'contexts', 'text-sources', 'questions']}
    outputs, catalog, provenance = {}, [], []
    for number, test_id, words, phonetics, morpheme in zip(SELECTED, IDS, WORDS, PHONETICS, MORPHEMES):
        title, block = blocks[number]
        paragraphs = [line.strip() for line in block.splitlines() if re.match(r'^\(\d+\)', line)]
        assert len(paragraphs) == 3
        body = '\n\n'.join(paragraphs) + '\n'
        parts = list(re.finditer(r'\((\d+)\)\s+(.+?)(?=\s+\(\d+\)|$)', ' '.join(paragraphs)))
        assert [int(m[1]) for m in parts] == list(range(1, len(parts)+1))
        assert len(parts) == (15 if number == 11 else 16)
        sentences = [m[2] for m in parts]
        target = next(i+1 for i, sentence in enumerate(sentences) if re.search(r'\b' + re.escape(morpheme) + r'\b', sentence))
        context = 'reading'
        rows['tests'].append([test_id, title + ' — авторская тренировка', 'author-practice', 4, 'Русский язык', 'ru'])
        rows['contexts'].append([test_id, context, title, ''])
        outputs[ROOT / 'data/contexts' / f'{test_id}.{context}.BodyMarkdown.md'] = body.encode()
        for i, sentence in enumerate(sentences, 1):
            rows['text-sources'].append([test_id, f's{i}', 'context', context, i, sentence])
        rows['text-sources'].append([test_id, 'local', 'question', 'q2', None, phonetics])
        all_sources = [f's{i}' for i in range(1, len(sentences)+1)]
        first_sources = [f's{n}' for n in re.findall(r'\((\d+)\)', paragraphs[0])]
        specs = [
            ('stress', 'Поставьте ударение в словах. Правильность не проверяется.', {'words': [{'id': f'w{i}', 'text': word} for i, word in enumerate(words, 1)]}),
            ('selection', 'Выберите слово, в котором букв больше, чем звуков. Перетащите его в рабочую область.', {'sourceIds': ['local'], 'selectionMode': 'single'}),
            ('text', 'Определите основную мысль текста и запишите её одним или двумя предложениями.', {'label': 'Основная мысль текста', 'prefix': None}),
            ('outline', 'Составьте план текста из трёх пунктов: по одному для каждого абзаца.', {'labels': ['Первый пункт', 'Второй пункт', 'Третий пункт']}),
            ('morpheme', f'Выберите слово «{morpheme}» из предложения ({target}) и обозначьте его части.', {'sourceIds': [f's{target}'], 'targetDiagramMarkdown': None}),
            ('noun', 'Выберите из предложения (1) имя существительное. Укажите его род, число и падеж.', {'sourceIds': ['s1']}),
            ('pairs', 'Найдите в тексте сочетание прилагательного с существительным. Составьте пару и укажите признаки прилагательного.', {'sourceIds': all_sources}),
            ('selection', 'Выберите в первом абзаце несколько слов, которые помогают понять тему текста.', {'sourceIds': first_sources, 'selectionMode': 'multiple'})]
        for i, (kind, prompt, config) in enumerate(specs, 1):
            rows['questions'].append([test_id, f'q{i}', i, 'language', kind, prompt, str(i > 2).lower(), context if i > 2 else None, json.dumps(config, ensure_ascii=False, separators=(',', ':'))])
        catalog.append({'id': test_id, 'title': title})
        provenance.append({'sourceNumber': number, 'testId': test_id, 'title': title, 'paragraphs': 3, 'sentences': len(sentences), 'bodySha256': hashlib.sha256(body.encode()).hexdigest()})
    # Preserve all original source/fixture bytes; detect conflicts before any write.
    for name, records in rows.items():
        path = ROOT / 'data' / (name + '.tsv')
        original = path.read_bytes()
        suffix = ''.join(record(row) for row in records).encode()
        existing = list(csv.DictReader(io.StringIO(original.decode()), delimiter='\t'))
        column = 'Id' if name == 'tests' else 'TestId'
        if any(row[column] in IDS for row in existing):
            assert original.endswith(suffix), 'Conflicting or partial authored table; reconcile before changing it'
        else:
            assert original.endswith(b'\n')
            outputs[path] = original + suffix
    metadata = {'format': 'vpr-publication-content/1', 'sourceUrl': 'https://chatgpt.com/share/6b0b13f8-ea3c-83ed-8221-9a765b359866',
        'approvalRef': 'Plan0037/BQ4', 'rights': 'Stakeholder confirms authorship right to use the eight passages as-is', 'passages': provenance}
    outputs[ROOT / 'tools/publication/content-provenance.json'] = (json.dumps(metadata, ensure_ascii=False, indent=2) + '\n').encode()
    outputs[ROOT / 'node/shells/main/src/publication.ts'] = ('// Generated from the approved source inventory; no reference plans or answers.\nexport const publication = ' + json.dumps(catalog, ensure_ascii=False, indent=2) + ' as const;\n').encode()
    for path, data in outputs.items():
        if path.exists() and path.suffix != '.tsv': assert path.read_bytes() == data, f'Conflicting target: {path.name}'
        assert not path.is_symlink()
    for path, data in outputs.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    print('Imported approved8passages/24paragraphs/127sentences/64questions; original source fixture retained; no internal plans imported')


if __name__ == '__main__': main()
