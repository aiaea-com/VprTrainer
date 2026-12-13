// Product-owned TLS renewal worker, shipped in the release artifact, never Helm source.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {X509Certificate,createPrivateKey,createPublicKey} from 'node:crypto';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

export const NS='yy-vprtrainer-dev', LEAF='yy-vprtrainer-dev-leaf', TARGET='yy-vprtrainer-dev-fullchain';
export const HOST='preflight-0037c0ffee01.dev.vprtrainer.online';
export const ROOT_SHA='C4:47:6D:A4:21:FF:38:72:F8:C5:BB:15:8B:9B:BC:0B:54:2E:1A:1B:6D:87:D0:02:2E:71:A5:F2:9C:E2:00:F0';
const publicDer=key=>createPublicKey(key).export({type:'spki',format:'der'});
let stage='entry';
export function serviceAccountConfig(){
  return {apiVersion:'v1',kind:'Config',clusters:[{name:'preview',cluster:{server:'https://kubernetes.default.svc:443','certificate-authority':'/var/run/secrets/kubernetes.io/serviceaccount/ca.crt'}}],
    users:[{name:'reconciler',user:{tokenFile:'/var/run/secrets/kubernetes.io/serviceaccount/token'}}],
    contexts:[{name:'preview',context:{cluster:'preview',user:'reconciler',namespace:NS}}],'current-context':'preview'};
}
export function verifiedData(source,rootPem,{host=HOST,rootFingerprint=ROOT_SHA,now=Date.now()}={}){
  assert.equal(source.type,'kubernetes.io/tls');
  const root=new X509Certificate(rootPem);
  assert.equal(root.fingerprint256,rootFingerprint);assert.ok(root.ca&&root.verify(root.publicKey));
  assert.ok(Date.parse(root.validFrom)<=now&&Date.parse(root.validTo)>now+60000);
  const chain=Buffer.from(source.data['tls.crt'],'base64').toString('utf8').match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g);
  assert.ok(chain?.length===1||chain?.length===2);
  if(chain.length===2)assert.equal(new X509Certificate(chain[1]).fingerprint256,root.fingerprint256);
  const leaf=new X509Certificate(chain[0]);
  assert.ok(!leaf.ca&&leaf.checkIssued(root)&&leaf.verify(root.publicKey));
  assert.equal(leaf.checkHost(host,{subject:'never',wildcards:false}),host);
  assert.equal(leaf.subjectAltName,'DNS:'+host,'Only the allocated SAN is allowed');
  assert.ok(Date.parse(leaf.validFrom)<=now&&Date.parse(leaf.validTo)>now+60000);
  assert.ok(Date.parse(leaf.validTo)-Date.parse(leaf.validFrom)<=24*3600000+1000);
  const key=Buffer.from(source.data['tls.key'],'base64');
  assert.deepEqual(publicDer(createPrivateKey(key)),leaf.publicKey.export({type:'spki',format:'der'}));
  assert.equal(leaf.publicKey.asymmetricKeyType,'ec');
  assert.equal(leaf.publicKey.asymmetricKeyDetails.namedCurve,'prime256v1');
  return {'tls.crt':Buffer.from(chain[0].trim()+'\n'+root.toString().trim()+'\n').toString('base64'),'tls.key':source.data['tls.key']};
}

export function project(source,target,rootPem,uid,validate=verifiedData){
  assert.equal(target.metadata.uid,uid);assert.equal(target.metadata.name,TARGET);assert.equal(target.metadata.namespace,NS);
  assert.equal(target.metadata.labels?.['architecture.aiaea.com/tenant'],'yy-team');
  assert.equal(target.metadata.annotations?.['architecture.aiaea.com/purpose'],'vprtrainer-renewing-fullchain');
  assert.equal(target.type,'kubernetes.io/tls');assert.ok(target.metadata.resourceVersion);
  const data=validate(source,rootPem);
  if(JSON.stringify(target.data)===JSON.stringify(data))return null;
  return {...target,data};
}

function main(){
  assert.notEqual(Number(spawnSync('id',['-u'],{encoding:'utf8'}).stdout.trim()),0);
  const create=process.argv[2]==='--create';assert.ok(create||process.argv.length===2);
  const args=create?['--context','aiaea-dev']:[];
  let scratch;
  if(!create){
    stage='explicit-serviceaccount-client';
    scratch=fs.mkdtempSync(path.join(os.tmpdir(),'vpr-tls-api-'));fs.chmodSync(scratch,0o700);
    const filename=path.join(scratch,'config.json');
    fs.writeFileSync(filename,JSON.stringify(serviceAccountConfig()),{mode:0o600,flag:'wx'});
    args.push('--kubeconfig',filename);
  }
  try{
  const run=(commands,input)=>{
    stage='api-'+commands.slice(0,3).join('-');
    const p=spawnSync('kubectl',[...args,'--request-timeout=20s','-n',NS,...commands],{input:input&&JSON.stringify(input),encoding:'utf8',timeout:30000,maxBuffer:1024*1024});
    if(p.status!==0){
      const category=['Forbidden','Unauthorized','no such file','permission denied','connection refused','certificate','context','configuration','localhost:8080','not found'].find(word=>(p.stderr??'').toLowerCase().includes(word.toLowerCase()))??'unclassified';
      console.error(JSON.stringify({apiExit:p.status,signal:p.signal,errorCode:p.error?.code,category}));
    }
    assert.equal(p.status,0,'Scoped TLS API operation failed; stop without replay');return p.stdout;
  };
  const source=JSON.parse(run(['get','secret',LEAF,'-o','json']));
  stage='public-root-read';const root=fs.readFileSync(new URL('./aiaea-development-ca.pem',import.meta.url));
  let target;
  if(create){
    assert.equal(JSON.parse(run(['auth','whoami','-o','json'])).status.userInfo.username,'admin');
    assert.equal(run(['get','namespace',NS,'-o','jsonpath={.metadata.uid}']),'07a12d96-79ad-4257-8456-3678422cdf50');
    assert.equal(run(['get','namespace','kube-system','-o','jsonpath={.metadata.uid}']),'914a9fec-7aeb-487f-831c-92ec49790e72');
    assert.equal(run(['get','secret',TARGET,'--ignore-not-found','-o','jsonpath={.metadata.uid}']).trim(),'','Never overwrite a populated target');
    const candidate={apiVersion:'v1',kind:'Secret',metadata:{name:TARGET,namespace:NS,labels:{'architecture.aiaea.com/tenant':'yy-team'},annotations:{'architecture.aiaea.com/purpose':'vprtrainer-renewing-fullchain'}},type:'kubernetes.io/tls',data:verifiedData(source,root)};
    // Raw API/stdin avoids kubectl's apply annotation or Secret values in arguments.
    target=JSON.parse(run(['create','--raw','/api/v1/namespaces/'+NS+'/secrets','-f','-'],candidate));
  }else{
    assert.match(process.env.VPR_TLS_TARGET_UID??'',/^[a-f0-9-]{36}$/);
    target=JSON.parse(run(['get','secret',TARGET,'-o','json']));
    stage='validate-source-and-target';const next=project(source,target,root,process.env.VPR_TLS_TARGET_UID);
    if(next)target=JSON.parse(run(['replace','--raw','/api/v1/namespaces/'+NS+'/secrets/'+TARGET,'-f','-'],next));
  }
  const observed=JSON.parse(run(['get','secret',TARGET,'-o','json']));
  stage='private-readback';assert.equal(observed.metadata.uid,target.metadata.uid);assert.deepEqual(observed.data,verifiedData(source,root));
  console.log(JSON.stringify({passed:true,targetUid:observed.metadata.uid,leafResourceVersion:source.metadata.resourceVersion,serial:new X509Certificate(Buffer.from(source.data['tls.crt'],'base64')).serialNumber}));
  }finally{if(scratch)fs.rmSync(scratch,{recursive:true});}
}
if(process.argv[1]&&fs.existsSync(process.argv[1])&&fs.realpathSync(path.resolve(process.argv[1]))===fs.realpathSync(fileURLToPath(import.meta.url))){
  try{main();}catch(error){console.error('STOP: fullchain '+error.name+' at '+stage+'; preserve serving bytes; inspect actual state before another write.');process.exitCode=1;}
}
