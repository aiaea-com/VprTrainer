#!/usr/bin/env bash
# Trusted CI publication only; branch->Temp, main->Dev, exact main tag->Prod.
set +x
set -euo pipefail
[[ $(id -u) != 0 && $# == 1 ]]
[[ ${GITHUB_REPOSITORY:-} == aiaea-com/VprTrainer ]]
[[ ${GITHUB_EVENT_NAME:-} == push || ${GITHUB_EVENT_NAME:-} == workflow_dispatch ]]
case ${GITHUB_REF:-} in
  refs/heads/main)
    repository=raw-dev-hosted
    version="0.1.2-dev%2B${GITHUB_SHA:?}"
    ;;
  refs/tags/v0.1.0|refs/tags/v0.1.1|refs/tags/v0.1.2)
    [[ ${GITHUB_EVENT_NAME:-} == push ]]
    repository=raw-prod-hosted
    version=${GITHUB_REF#refs/tags/v}
    root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
    export GIT_TERMINAL_PROMPT=0
    git -c safe.directory="$root" -c http.lowSpeedLimit=1 -c http.lowSpeedTime=30 -C "$root" fetch --no-tags --depth=1 origin refs/heads/main:refs/remotes/origin/main
    [[ $(git -c safe.directory="$root" -C "$root" rev-parse refs/remotes/origin/main) == "${GITHUB_SHA:?}" ]]
    ;;
  refs/heads/*)
    repository=raw-temp-hosted
    version="0.1.2-feature%2B${GITHUB_SHA:?}"
    ;;
  *) echo 'Unselected source/publication route.' >&2; exit 1 ;;
esac
[[ ${GITHUB_SHA:-} =~ ^[a-f0-9]{40}$ ]]
[[ ${NEXUS_BASEURL%/} == https://nexus.tools.aiaea.com ]]
archive=$1
[[ -f "$archive" && ! -L "$archive" ]]
state=$(mktemp -d "${RUNNER_TEMP:?}/vpr-publish.XXXXXXXX")
cleanup() {
  python3 - "$state" "$RUNNER_TEMP" <<'PY'
from pathlib import Path
import os,shutil,sys
path,parent=map(Path,sys.argv[1:]);assert path.parent.resolve()==parent.resolve()
assert not path.is_symlink() and path.name.startswith('vpr-publish.') and path.stat().st_uid==os.getuid()
shutil.rmtree(path)
PY
}
trap cleanup EXIT
python3 - "$state/curl.conf" "$archive" <<'PY'
from pathlib import Path
import base64,json,os,sys,tarfile
file,archive=map(Path,sys.argv[1:]);assert os.environ['NEXUS_CI_USERNAME'] and os.environ['NEXUS_CI_PASSWORD']
with tarfile.open(archive,'r:gz') as tar:
    manifest=json.load(tar.extractfile('./release-manifest.json'))
assert manifest['sourceCommit']==os.environ['GITHUB_SHA'] and manifest['syntheticContent'] is False
assert manifest['contentProfile']=='authored-eight'
assert manifest['approvedSourceNumbers']==[6,7,9,10,11,12,14,15]
assert manifest['publishedTestIds']==['rainbow','fog','snow','wind','ice','rain','road','gas']
auth=base64.b64encode((os.environ['NEXUS_CI_USERNAME']+':'+os.environ['NEXUS_CI_PASSWORD']).encode()).decode()
file.touch(mode=0o600);file.write_text('header = "Authorization: Basic '+auth+'"\n')
PY
unset NEXUS_CI_PASSWORD
url="${NEXUS_BASEURL%/}/repository/${repository}/launchers/VprTrainer.Api/VprTrainer.Api.${version}.tar.gz"
sha=$(sha256sum "$archive" | cut -d' ' -f1)
status=$(curl -q --silent --show-error --proto '=https' --tlsv1.2 --connect-timeout 10 --max-time 30 \
  --config "$state/curl.conf" --head --output "$state/head" --write-out '%{http_code}' "$url")
[[ $status == 404 ]] || { echo 'Publication target is not confirmed absent; stop without overwrite.' >&2; exit 1; }
curl -q --fail --silent --show-error --proto '=https' --tlsv1.2 --connect-timeout 10 --max-time 120 \
  --config "$state/curl.conf" --upload-file "$archive" --output "$state/put-response" "$url"
curl -q --fail --silent --show-error --proto '=https' --tlsv1.2 --connect-timeout 10 --max-time 120 \
  --config "$state/curl.conf" --output "$state/readback.tar.gz" "$url"
printf '%s  %s\n' "$sha" "$state/readback.tar.gz" | sha256sum --check --status
anonymous=$(curl -q --silent --show-error --proto '=https' --tlsv1.2 --connect-timeout 10 --max-time 120 \
  --output "$state/anonymous.tar.gz" --write-out '%{http_code}' "$url")
public=false
if [[ $anonymous == 200 ]]; then
  printf '%s  %s\n' "$sha" "$state/anonymous.tar.gz" | sha256sum --check --status
  public=true
fi
receipt="$archive.publication.json"
python3 - "$receipt" "$url" "$sha" "$public" <<'PY'
from pathlib import Path
import json,os,sys
file,url,sha,public=sys.argv[1:]
Path(file).write_text(json.dumps({'format':'vprtrainer-publication/1','sourceCommit':os.environ['GITHUB_SHA'],
    'artifactUrl':url,'sha256':sha,'anonymousReadVerified':public=='true','syntheticContent':False,'contentProfile':'authored-eight'},indent=2)+'\n')
PY
printf 'Verified artifact: %s\nSHA256: %s\nAnonymous runtime read verified: %s\n' "$url" "$sha" "$public"
printf 'publication_receipt=%s\n' "$receipt" >> "${GITHUB_OUTPUT:?}"
