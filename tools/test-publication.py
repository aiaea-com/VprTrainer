"""Source/export/real-reader integration checks; only owned temporary fixtures."""
import csv
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
sys.dont_write_bytecode = True
SPEC = importlib.util.spec_from_file_location('publication_filter', ROOT / 'tools/filter-publication.py')
FILTER = importlib.util.module_from_spec(SPEC); SPEC.loader.exec_module(FILTER)
META = json.loads((ROOT / 'tools/publication/content-provenance.json').read_text())


class Publication(unittest.TestCase):
    def test_uat_templates_and_editorial_constraints(self):
        review = json.loads((ROOT / 'tools/publication/uat-editorial-review.json').read_text())
        for test_id in FILTER.IDS:
            tasks = [json.loads((ROOT / f'data/questions/{test_id}.q{n}.ConfigJson.json').read_text()) for n in range(1, 13)]
            evidence = review[test_id]
            passage = ' '.join(s['text'] for s in evidence['comprehension']['evidence'])
            words = list(dict.fromkeys(re.findall(r'[А-Яа-яЁё]+', passage)))
            self.assertEqual([s['text'] for s in tasks[0]['sections'][1:]], sorted(words, key=lambda w: -len(w))[:4])
            self.assertTrue(4 <= len(tasks[1]['sections'][1].split()) <= 6)
            self.assertEqual(tasks[1]['sections'][2]['type'], 'text-input')
            self.assertEqual(tasks[2]['sections'][0], 'Что хотел сказать автор читателю? Определи основную мысль текста.')
            self.assertEqual(tasks[3]['sections'][0], 'Составь план текста из трёх пунктов. В ответе ты можешь использовать сочетания слов или предложения.')
            for section in tasks[3]['sections'][1:]:
                self.assertEqual(len(section['options']), 3)
                self.assertEqual(set(section['options'].values()), set(evidence['comprehension']['outline']))
                for option in section['options'].values():
                    self.assertTrue(3 <= len(option.split()) <= 5, option)
            self.assertEqual(tasks[4]['sections'][0], 'Выбери вопрос, который поможет определить, насколько точно твои одноклассники поняли его содержание.')
            self.assertEqual(len(tasks[4]['sections'][1]['options']), 3)
            for number, field in [(6, 'meaning'), (7, 'synonym')]:
                authored = evidence['vocabulary'][field]
                section = tasks[number - 1]['sections'][-1]
                self.assertEqual(set(section['options'].values()), {authored[2], *(v[0] for v in authored[3])})
                self.assertTrue(all(v[1].strip() for v in authored[3]))
            self.assertGreaterEqual(len(tasks[8]['sections'][1]['validation']), 3)
            self.assertGreaterEqual(len(tasks[9]['sections'][1]['validation']), 2)
            self.assertGreaterEqual(len(tasks[10]['sections'][1]['validation']), 2)
            grammar = evidence['grammar']
            for word in tasks[8]['sections'][1]['validation']:
                self.assertIn(word.lower(), grammar['nounSentence'].lower())
            for pair in grammar['pairs']:
                for word in pair: self.assertIn(word.lower(), grammar['adjectiveSentence'].lower())
            for word in grammar['verbs']:
                self.assertIn(word.lower(), grammar['verbSentence'].lower())
            self.assertIn('Укажи род, склонение, число, падеж', tasks[8]['sections'][2])
            self.assertIn('Укажи число, род (если есть), падеж', tasks[9]['sections'][2])
            self.assertEqual(tasks[9]['sections'][3]['parts'][0]['type'], 'string')
            self.assertEqual([p['key'] for p in tasks[9]['sections'][3]['parts']], ['word', 'number', 'gender', 'case'])
            self.assertTrue(tasks[11]['sections'][0].startswith('Подумай и выбери'))
            self.assertEqual(len(tasks[11]['sections'][1]['options']), 3)

    def test_twelve_template_authoring_is_reproducible_and_preserves_passage_provenance(self):
        subprocess.run([sys.executable, str(ROOT / 'tools/author-section-corpus.py'), '--check'],
                       cwd=ROOT, check=True, timeout=20, capture_output=True)
        sections = json.loads((ROOT / 'tools/publication/section-provenance.json').read_text())
        self.assertEqual([p['testId'] for p in sections['passages']], FILTER.IDS)
        for selected, original in zip(sections['passages'], META['passages']):
            self.assertEqual(selected['passageSha256'], original['bodySha256'])
            self.assertEqual(selected['tasks'], 12)

    def test_exact_source_inventory_paragraphs_numbers_hashes_and_no_plans(self):
        self.assertEqual([p['sourceNumber'] for p in META['passages']], FILTER.NUMBERS)
        self.assertEqual([p['testId'] for p in META['passages']], FILTER.IDS)
        for passage in META['passages']:
            body = (ROOT / f"data/contexts/{passage['testId']}.reading.BodyMarkdown.md").read_bytes()
            self.assertEqual(hashlib.sha256(body).hexdigest(), passage['bodySha256'])
            self.assertEqual(len(body.decode().strip().split('\n\n')), 3)
            numbers = [int(n) for n in re.findall(r'\((\d+)\)', body.decode())]
            self.assertEqual(numbers, list(range(1, passage['sentences']+1)))
            self.assertNotIn('План:', body.decode())
            self.assertNotIn('Внутренний план', body.decode())

    def fixture(self):
        base = ROOT / 'dotnet/launchers/VprTrainer.Api/bin/publication-tests'
        base.mkdir(parents=True, exist_ok=True)
        temporary = tempfile.TemporaryDirectory(prefix='owned-', dir=base)
        self.addCleanup(temporary.cleanup)
        target = Path(temporary.name) / 'resources'
        shutil.copytree(ROOT / 'data', target)
        FILTER.filter_resources(target)
        return target

    def test_export_keeps_exact_eight_and_no_demo_sidecars(self):
        root = self.fixture()
        tests = list(csv.DictReader(io.StringIO((root / 'tests.tsv').read_text()), delimiter='\t'))
        self.assertEqual([t['Id'] for t in tests], FILTER.IDS)
        self.assertFalse(list(root.rglob('demo.*')))
        questions = list(csv.DictReader(io.StringIO((root / 'questions.tsv').read_text()), delimiter='\t'))
        self.assertEqual(len(questions), 96)
        self.assertEqual({q['TestId'] for q in questions}, set(FILTER.IDS))

    def test_actual_production_reader_api_admits_filtered_eight_and_rejects_demo(self):
        root = self.fixture()
        dll = ROOT / 'dotnet/launchers/VprTrainer.Api/bin/Release/net10.0/VprTrainer.Api.dll'
        self.assertTrue(dll.is_file(), 'Build/test Release first; do not silently skip real-reader qualification')
        env = {k:v for k,v in os.environ.items() if not k.startswith(('NEXUS_', 'GITHUB_')) and k not in ['KUBERNETES_CI_CONFIG', 'AIAEA_API_TOKEN']}
        env.update(ResourcesDirectory=str(root), DOTNET_ENVIRONMENT='Production')
        with (root.parent / 'server.log').open('w+') as log:
            process = subprocess.Popen(['dotnet', str(dll), '--urls', 'http://127.0.0.1:0'], env=env, stdout=log, stderr=subprocess.STDOUT)
            try:
                deadline = time.monotonic() + 40
                while time.monotonic() < deadline:
                    self.assertIsNone(process.poll(), 'Real API stopped before becoming ready')
                    log.seek(0); match = re.search(r'Now listening on: (http://127\.0\.0\.1:\d+)', log.read())
                    if match:
                        url = match[1]
                        try:
                            with urllib.request.urlopen(url + '/health/ready', timeout=1) as r:
                                if r.status == 200: break
                        except urllib.error.HTTPError as error: error.close()
                    time.sleep(.1)
                else: self.fail('Filtered corpus did not become ready')
                for test_id in FILTER.IDS:
                    with urllib.request.urlopen(url + '/api/tests/' + test_id, timeout=3) as r:
                        item = json.load(r)
                        self.assertEqual(item['test']['id'], test_id)
                        self.assertEqual(item['schemaVersion'], 2)
                        self.assertEqual(len(item['tasks']), 12)
                        self.assertRegex(item['definitionRevision'], r'^[a-f0-9]{64}$')
                        public = json.dumps(item)
                        for private in ['"validation"', '"scoring"', '"awards"']:
                            self.assertNotIn(private, public)
                        self.assertIn('no-store', r.headers['Cache-Control'])
                with self.assertRaises(urllib.error.HTTPError) as error:
                    urllib.request.urlopen(url + '/api/tests/demo', timeout=3)
                self.assertEqual(error.exception.code, 404)
                error.exception.close()
            finally:
                process.terminate()
                try: process.wait(timeout=10)
                except subprocess.TimeoutExpired: process.kill(); process.wait(timeout=5)


if __name__ == '__main__': unittest.main()
