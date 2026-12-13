import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {X509Certificate} from 'node:crypto';
import {verifiedData,project,serviceAccountConfig,HOST,NS,TARGET} from '../../shells/fullchain/fullchain.mjs';

function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'yy-fullchain-fixture-'));fs.chmodSync(root,0o700);
  t.after(()=>fs.rmSync(root,{recursive:true}));
  const run=args=>{const p=spawnSync('openssl',args,{cwd:root,encoding:'utf8',timeout:15000});assert.equal(p.status,0,'OpenSSL fixture failed');};
  run(['req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes','-keyout','root.key','-out','root.pem','-days','2','-subj','/CN=Fixture Root','-addext','basicConstraints=critical,CA:TRUE']);
  fs.writeFileSync(path.join(root,'ext'),'basicConstraints=critical,CA:FALSE\nsubjectAltName=DNS:'+HOST+'\nkeyUsage=digitalSignature\nextendedKeyUsage=serverAuth\n');
  run(['req','-new','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes','-keyout','leaf.key','-out','leaf.csr','-subj','/CN=Fixture']);
  run(['x509','-req','-in','leaf.csr','-CA','root.pem','-CAkey','root.key','-CAcreateserial','-out','leaf.pem','-days','1','-extfile','ext']);
  const pem=fs.readFileSync(path.join(root,'root.pem'));
  const source={metadata:{resourceVersion:'1'},type:'kubernetes.io/tls',data:{'tls.crt':fs.readFileSync(path.join(root,'leaf.pem')).toString('base64'),'tls.key':fs.readFileSync(path.join(root,'leaf.key')).toString('base64')}};
  const options={rootFingerprint:new X509Certificate(pem).fingerprint256};
  return {root,pem,source,options,verify:(s=source,r=pem)=>verifiedData(s,r,options)};
}
test('validated leaf/root order, preserved key and unchanged-target no-op',t=>{
  const f=fixture(t),data=f.verify();
  assert.equal(Buffer.from(data['tls.crt'],'base64').toString().match(/BEGIN CERTIFICATE/g).length,2);
  assert.equal(data['tls.key'],f.source.data['tls.key']);
  const target={metadata:{name:TARGET,namespace:NS,uid:'owned-uid',resourceVersion:'2',labels:{'architecture.aiaea.com/tenant':'yy-team'},annotations:{'architecture.aiaea.com/purpose':'vprtrainer-renewing-fullchain'}},type:'kubernetes.io/tls',data};
  assert.equal(project(f.source,target,f.pem,'owned-uid',f.verify),null);
  const old=structuredClone(target);old.data['tls.crt']='old';
  const update=project(f.source,old,f.pem,'owned-uid',f.verify);assert.deepEqual(update.data,data);assert.equal(update.metadata.resourceVersion,'2');
  assert.throws(()=>project(f.source,target,f.pem,'foreign-uid',f.verify));
});
test('wrong root/host/expiry/key and foreign target cannot overwrite valid serving bytes',t=>{
  const f=fixture(t),good=f.verify();
  assert.throws(()=>verifiedData(f.source,f.pem)); // Fixture is not the pinned production root.
  assert.throws(()=>verifiedData(f.source,f.pem,{...f.options,host:'wrong.example'}));
  assert.throws(()=>verifiedData(f.source,f.pem,{...f.options,now:Date.now()+48*3600000}));
  const bad=structuredClone(f.source);bad.data['tls.key']=fs.readFileSync(path.join(f.root,'root.key')).toString('base64');
  assert.throws(()=>f.verify(bad));
  assert.equal(good['tls.key'],f.source.data['tls.key']);
});

test('projected ConfigMap-style symlink entrypoint executes its guards, not a silent import-only exit',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'yy-fullchain-entrypoint-'));t.after(()=>fs.rmSync(root,{recursive:true}));
  const link=path.join(root,'fullchain.mjs');
  fs.symlinkSync(new URL('../../shells/fullchain/fullchain.mjs',import.meta.url),link);
  const p=spawnSync(process.execPath,[link,'--invalid-fixture-mode'],{encoding:'utf8',timeout:15000});
  assert.equal(p.status,1);assert.match(p.stderr,/STOP: fullchain AssertionError/);
});

test('runtime client explicitly binds cluster-service TLS and rotating SA token file, never localhost or operator config',()=>{
  const config=serviceAccountConfig();
  assert.equal(config.clusters[0].cluster.server,'https://kubernetes.default.svc:443');
  assert.equal(config.clusters[0].cluster['certificate-authority'],'/var/run/secrets/kubernetes.io/serviceaccount/ca.crt');
  assert.deepEqual(config.users[0].user,{tokenFile:'/var/run/secrets/kubernetes.io/serviceaccount/token'});
  assert.equal(config.contexts[0].context.namespace,NS);
  assert.ok(!JSON.stringify(config).includes('insecure-skip-tls-verify'));
});
