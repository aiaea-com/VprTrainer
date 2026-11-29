"""Exclude source-only fixtures from a newly generated, owned release payload."""
import csv
import io
import json
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
IDS = ['rainbow', 'fog', 'snow', 'wind', 'ice', 'rain', 'road', 'gas']
NUMBERS = [6, 7, 9, 10, 11, 12, 14, 15]


def field(value):
    return '' if value is None else '"' + value.replace('"', '""') + '"'


def filter_resources(root):
    assert root.is_dir() and not root.is_symlink()
    assert all(not p.is_symlink() for p in root.rglob('*'))
    for name in ['tests', 'contexts', 'text-sources', 'questions']:
        path = root / (name + '.tsv')
        rows = list(csv.DictReader(io.StringIO(path.read_text()), delimiter='\t'))
        fields = list(rows[0])
        column = 'Id' if name == 'tests' else 'TestId'
        assert {row[column] for row in rows} == set(IDS) | {'demo'}
        selected = [row for row in rows if row[column] in IDS]
        if name == 'tests': assert [row['Id'] for row in selected] == IDS
        lines = ['\t'.join(fields) + '\n']
        for row in selected:
            # Only these typed nullable columns admit null in this authored corpus.
            values = [None if key in ['SentenceNumber', 'ContextId'] and row[key] == '' else row[key] for key in fields]
            lines.append('\t'.join(field(value) for value in values) + '\n')
        path.write_text(''.join(lines))
    for directory in ['contexts', 'questions']:
        for file in (root / directory).iterdir():
            assert file.is_file() and not file.is_symlink()
            owner = file.name.split('.')[0]
            assert owner in set(IDS) | {'demo'}
            if owner == 'demo': file.unlink()
    assert len(list((root / 'contexts').glob('*.md'))) == 8


def main():
    assert len(sys.argv) == 2 and os.getuid() != 0
    root = Path(sys.argv[1]).resolve()
    parent = ROOT / 'dotnet/launchers/VprTrainer.Api/bin/payloads'
    assert root.name == 'resources' and root.parent.name.startswith('payload.')
    assert root.parent.parent.resolve() == parent.resolve() and root.stat().st_uid == os.getuid()
    filter_resources(root)
    print('Publication payload contains only the approved8tests; synthetic fixture excluded')


if __name__ == '__main__': main()
