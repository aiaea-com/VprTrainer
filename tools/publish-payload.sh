#!/usr/bin/env bash
set +x
set -euo pipefail
[[ $(id -u) != 0 ]] || exit 1
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root"
status=$(git -c safe.directory="$root" status --porcelain --untracked-files=all)
[[ -z "$status" ]] || { echo 'Publish payloads only from complete clean source.' >&2; exit 1; }
commit=$(git -c safe.directory="$root" rev-parse HEAD)
if [[ -n ${GITHUB_SHA:-} ]]; then
  [[ $root == "${GITHUB_WORKSPACE:?}" && $commit == "$GITHUB_SHA" ]]
fi
[[ -f node/shells/main/dist/index.html ]] || { echo 'Build the frontend first.' >&2; exit 1; }
python3 - "$commit" <<'PY'
import json,pathlib,sys
dist=pathlib.Path('node/shells/main/dist')
commit=sys.argv[1]
assert json.loads((dist/'spa-build.json').read_text()) == {'sourceCommit':commit}, 'Stale SPA build identity'
manifest=json.loads((dist/'.vite/manifest.json').read_text())
assert commit.encode() in (dist/manifest['index.html']['file']).read_bytes(), 'SPA script identity mismatch'
PY
base="$root/dotnet/launchers/VprTrainer.Api/bin/payloads"
mkdir -p "$base"
payload=$(mktemp -d "$base/payload.XXXXXXXX")
(cd dotnet && dotnet publish launchers/VprTrainer.Api -c Release --no-restore --output "$payload")
mkdir "$payload/wwwroot"
cp -R node/shells/main/dist/. "$payload/wwwroot/"
mkdir "$payload/fullchain"
cp node/shells/fullchain/fullchain.mjs node/shells/fullchain/aiaea-development-ca.pem "$payload/fullchain/"
python3 tools/filter-publication.py "$payload/resources"
python3 - "$root" "$payload" <<'PY'
from pathlib import Path
import hashlib,json,subprocess,sys
root,payload=map(Path,sys.argv[1:])
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
commit=subprocess.check_output(['git','-c','safe.directory='+str(root),'rev-parse','HEAD'],cwd=root,text=True).strip()
files={str(p.relative_to(payload)):sha(p) for p in sorted(payload.rglob('*')) if p.is_file()}
assert all(not p.is_symlink() for p in payload.rglob('*'))
assert 'resources/tests.tsv' in files and 'wwwroot/index.html' in files
locks={str(p.relative_to(root)):sha(p) for p in sorted(root.glob('dotnet/**/packages.lock.json')) if '/obj/' not in str(p)}
locks['node/pnpm-lock.yaml']=sha(root/'node/pnpm-lock.yaml')
provenance=json.loads((root/'tools/publication/content-provenance.json').read_text())
manifest={'schemaVersion':1,'sourceCommit':commit,'syntheticContent':False,'contentProfile':'authored-eight',
          'approvedSourceNumbers':[p['sourceNumber'] for p in provenance['passages']],
          'publishedTestIds':[p['testId'] for p in provenance['passages']], 'publication':provenance,
           'toolchain':{'dotnetSdk':subprocess.check_output(['dotnet','--version'],cwd=root/'dotnet',text=True).strip(),
                        'dotnetRuntime':'10.0.12',
                        'node':subprocess.check_output(['node','--version'],text=True).strip().removeprefix('v'),
                        'pnpm':subprocess.check_output(['pnpm','--version'],text=True).strip()},
          'locks':locks,'files':files}
(payload/'release-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
PY
epoch=$(git -c safe.directory="$root" show -s --format=%ct HEAD)
archive="$payload.tar.gz"
tar --sort=name --mtime="@$epoch" --owner=0 --group=0 --numeric-owner -C "$payload" -cf - . | gzip -n > "$archive"
(cd "$(dirname "$archive")" && sha256sum "$(basename "$archive")") > "$archive.sha256"
printf 'Approved publication payload archive: %s\n' "$archive"
if [[ -n ${GITHUB_OUTPUT:-} ]]; then
  printf 'archive=%s\nchecksum=%s\n' "$archive" "$archive.sha256" >> "$GITHUB_OUTPUT"
fi
