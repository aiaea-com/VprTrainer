#!/usr/bin/env bash
set +x
set -euo pipefail
[[ $(id -u) != 0 ]]
[[ ${GITHUB_REPOSITORY:-} == aiaea-com/VprTrainer ]]
[[ ${GITHUB_EVENT_NAME:-} == push || ${GITHUB_EVENT_NAME:-} == pull_request ]]
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root"
state=$(mktemp -d "${RUNNER_TEMP:?}/vpr-qualify.XXXXXXXX")
cleanup() {
  python3 - "$state" "$RUNNER_TEMP" <<'PY'
from pathlib import Path
import os,shutil,sys
path,parent=map(Path,sys.argv[1:])
assert path.parent.resolve()==parent.resolve() and not path.is_symlink()
assert path.name.startswith('vpr-qualify.') and path.stat().st_uid==os.getuid()
shutil.rmtree(path)
PY
}
trap cleanup EXIT
export NPM_CONFIG_USERCONFIG="$state/npmrc"
python3 - "$state" <<'PY'
import base64,os,sys,xml.etree.ElementTree as E
from pathlib import Path
from urllib.parse import urlsplit
state=Path(sys.argv[1]);base=os.environ['NEXUS_BASEURL'].rstrip('/')
group='prod' if os.environ['GITHUB_REF'].startswith('refs/tags/') else 'dev'
url=urlsplit(base);assert url.scheme=='https' and url.hostname and not url.username and not url.query and not url.fragment
user=os.environ['NEXUS_CI_USERNAME'];password=os.environ['NEXUS_CI_PASSWORD'];assert user and password
root=E.Element('configuration');sources=E.SubElement(root,'packageSources');E.SubElement(sources,'clear')
E.SubElement(sources,'add',key='Aiaea',value=base+'/repository/nuget-'+group+'/index.json')
creds=E.SubElement(E.SubElement(root,'packageSourceCredentials'),'Aiaea')
E.SubElement(creds,'add',key='Username',value=user);E.SubElement(creds,'add',key='ClearTextPassword',value=password)
nuget=state/'NuGet.Config';nuget.touch(mode=0o600);E.ElementTree(root).write(nuget,encoding='utf-8',xml_declaration=True)
registry=base+'/repository/npm-'+group+'/'
auth=base64.b64encode((user+':'+password).encode()).decode()
config=state/'npmrc';config.touch(mode=0o600)
config.write_text('registry='+registry+'\n//'+registry.split('://',1)[1]+':_auth='+auth+'\n')
PY
unset NEXUS_CI_PASSWORD
# SDK owns Node, pnpm and its browser installation. Do not bootstrap shared tools here.
export TMPDIR="$state"
# Keep MSBuild in one process in the bounded ARC job; do not spawn child nodes.
(cd dotnet && dotnet restore VprTrainer.slnx --locked-mode -m:1 --configfile "$state/NuGet.Config")
(cd dotnet && dotnet test VprTrainer.slnx -c Release --no-restore -m:1 --verbosity minimal)
python3 tools/test-publication.py -v
(cd node && pnpm install --frozen-lockfile && pnpm test && pnpm build)
(cd node && pnpm test:e2e)
bash tools/publish-payload.sh
