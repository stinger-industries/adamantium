import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {ActivityBus} from '../activity.mjs';
import {AiWorkspace,validateProfile,resolvePinnedEndpoint} from '../intelligence.mjs';
import {TokenStore,DOOR_BASE} from '../door.mjs';
import {validateDoorUrl} from '../door-cli.mjs';
import {importObsidianVault} from '../obsidian-import.mjs';
import {VaultWorkspace} from '../vault-workspace.mjs';
import {packageFiles} from '../package-drop.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const rootDir=path.join(here,'..');
const serverScript=path.join(rootDir,'server.mjs');
const cliScript=path.join(rootDir,'adamantium-cli.mjs');

const freePort=async()=>{const s=net.createServer();s.listen(0,'127.0.0.1');await once(s,'listening');const p=s.address().port;await new Promise(r=>s.close(r));return p;};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

async function bootServer({write=true}={}){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'adamantium-sec-'));
 const vault=path.join(root,'vault'),dataDir=path.join(root,'data');
 await fs.mkdir(path.join(vault,'.obsidian'),{recursive:true});
 await fs.mkdir(path.join(vault,'Private'),{recursive:true});
 await fs.writeFile(path.join(vault,'Home.md'),'# Home\nPublic note.\n');
 await fs.writeFile(path.join(vault,'Private','Secret.md'),'# Secret\nShould be excluded.\n');
 await fs.writeFile(path.join(vault,'secrets.env'),'API_KEY=should-not-be-read\n');
 await fs.writeFile(path.join(vault,'Notes.base'),'views:\n  - type: table\n    name: All\n');
 await fs.writeFile(path.join(vault,'.obsidian','app.json'),JSON.stringify({userIgnoreFilters:['Private/']}));
 const port=await freePort();let errors='';
 const child=spawn(process.execPath,[serverScript],{
  env:{...process.env,PORT:String(port),ADAMANTIUM_VAULT:vault,ADAMANTIUM_DATA_DIR:dataDir,...(write?{ADAMANTIUM_VAULT_WRITE:'1'}:{}),ADAMANTIUM_REUSE_INDEX:'0'},
  stdio:['ignore','pipe','pipe'],windowsHide:true
 });
 child.stderr.on('data',b=>errors+=b);
 const base='http://127.0.0.1:'+port;
 await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error(errors||'Startup timeout')),20000);
  child.once('error',reject);
  child.stdout.on('data',b=>{if(String(b).includes('Adamantium:')){clearTimeout(timer);resolve();}});
 });
 for(let i=0;i<120;i++){if((await (await fetch(base+'/api/status')).json()).phase==='ready')break;await sleep(100);}
 const ownerHeaders={'X-Adamantium-Session':fsSync.readFileSync(path.join(dataDir,'owner-session.token'),'utf8').trim()};
 const stop=async()=>{if(child.exitCode===null){const ended=once(child,'exit');child.kill();await ended;}await fs.rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});};
 const mint=(actor,scope)=>{const out=path.join(root,'tok-'+actor+'.token');const r=spawnSync(process.execPath,[cliScript,'door','mint',actor,'--scope',scope,'--out',out],{env:{...process.env,ADAMANTIUM_DATA_DIR:dataDir},encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return fsSync.readFileSync(out,'utf8').trim();};
 return {root,vault,dataDir,base,ownerHeaders,stop,mint};
}

test('A01 + A03: GET obsidian-import is strictly read-only; POST requires same-origin Origin; state-changing routes reject missing/foreign Origin',async t=>{
 const s=await bootServer({write:true});t.after(s.stop);
 // Unauthenticated request is refused (401)
 assert.equal((await fetch(s.base+'/api/workspace/obsidian-import')).status,401);
 // GET obsidian-import must NOT write Adamantium-settings.json or Adamantium-bookmarks.json
 const preview=await fetch(s.base+'/api/workspace/obsidian-import',{headers:s.ownerHeaders});
 assert.equal(preview.status,200);
 const previewJson=await preview.json();
 assert.equal(previewJson.hasObsidian,true);
 assert.deepEqual(previewJson.written,[]);
 assert.equal(fsSync.existsSync(path.join(s.vault,'Adamantium-settings.json')),false,'GET must not write settings');
 assert.equal(fsSync.existsSync(path.join(s.vault,'Adamantium-bookmarks.json')),false,'GET must not write bookmarks');

 // POST without Origin or with foreign Origin is refused (403)
 const noOrigin=await fetch(s.base+'/api/workspace/obsidian-import',{method:'POST',headers:{'Content-Type':'application/json',...s.ownerHeaders},body:'{}'});
 assert.equal(noOrigin.status,403);
 const foreignOrigin=await fetch(s.base+'/api/workspace/obsidian-import',{method:'POST',headers:{Origin:'https://evil.example','Content-Type':'application/json',...s.ownerHeaders},body:'{}'});
 assert.equal(foreignOrigin.status,403);
 const noOriginSave=await fetch(s.base+'/api/workspace/save',{method:'POST',headers:{'Content-Type':'application/json',...s.ownerHeaders},body:JSON.stringify({path:'Home.md',body:'x',expectedHash:null})});
 assert.equal(noOriginSave.status,403);

 // POST with same-origin Origin succeeds and writes atomically
 const applied=await fetch(s.base+'/api/workspace/obsidian-import',{method:'POST',headers:{Origin:s.base,'Content-Type':'application/json',...s.ownerHeaders},body:'{}'});
 assert.equal(applied.status,200);
 const appliedJson=await applied.json();
 assert.deepEqual(appliedJson.written,['Adamantium-settings.json','Adamantium-bookmarks.json']);
 assert.equal(fsSync.existsSync(path.join(s.vault,'Adamantium-settings.json')),true);
});

test('A02: unified read policy blocks hidden paths, excluded folders, unapproved extensions, and >2 MiB files across UI and Door',async t=>{
 const s=await bootServer({write:true});t.after(s.stop);
 const bigPath=path.join(s.vault,'Huge.md');
 await fs.writeFile(bigPath,'x'.repeat(2*1024*1024+16));
 const reader=s.mint('policy-reader','read');

 // UI /api/workspace/file checks
 assert.equal((await fetch(s.base+'/api/workspace/file?path=.obsidian/app.json',{headers:s.ownerHeaders})).status,403,'hidden path refused on UI');
 assert.equal((await fetch(s.base+'/api/workspace/file?path=Private/Secret.md',{headers:s.ownerHeaders})).status,403,'excluded folder refused on UI');
 assert.equal((await fetch(s.base+'/api/workspace/file?path=secrets.env',{headers:s.ownerHeaders})).status,403,'unsupported extension refused on UI');
 assert.equal((await fetch(s.base+'/api/workspace/file?path=Huge.md',{headers:s.ownerHeaders})).status,413,'oversized file refused before read on UI');
 assert.equal((await fetch(s.base+'/api/workspace/file?path=Home.md',{headers:s.ownerHeaders})).status,200,'allowed note readable on UI');

 // UI /api/workspace/base rejects non-.base files
 assert.equal((await fetch(s.base+'/api/workspace/base?file=Home.md',{headers:s.ownerHeaders})).status,403,'base route requires .base extension');
 assert.equal((await fetch(s.base+'/api/workspace/base?file=.obsidian/app.json',{headers:s.ownerHeaders})).status,403,'base route refuses hidden');

 // Door GET /note enforces the exact same policy
 const doorGet=p=>fetch(s.base+DOOR_BASE+'/note?path='+encodeURIComponent(p),{headers:{Authorization:'Bearer '+reader}});
 assert.equal((await doorGet('.obsidian/app.json')).status,403,'hidden path refused on Door');
 assert.equal((await doorGet('Private/Secret.md')).status,403,'excluded folder refused on Door');
 assert.equal((await doorGet('secrets.env')).status,403,'unsupported extension refused on Door');
 assert.equal((await doorGet('Huge.md')).status,413,'oversized file refused on Door');
 assert.equal((await doorGet('Home.md')).status,200,'allowed note readable on Door');
});

test('A04: private note excerpts are never silently sent to another provider unless allowFailover: true is passed',async()=>{
 const calls=[];
 const fetcher=async(url,options)=>{
  const port=Number(new URL(url).port);
  if(url.endsWith('/models'))return {ok:true,json:async()=>({data:[{id:'m'}]})};
  calls.push({port,body:options.body});
  if(port===1111)return {ok:false,status:429,text:async()=>'rate limit'};
  return {ok:true,status:200,json:async()=>({choices:[{message:{content:'Fallback answer'}}]})};
 };
 const ai=new AiWorkspace({
  bus:new ActivityBus(),
  document:id=>({id,title:'Private',path:'private.md',body:'TOP SECRET NOTE EXCERPT'}),
  search:()=>[],
  fetcher
 });
 const p1=await ai.attach({schema:'adamantium.ai/v1',name:'Chosen',model:'m',endpoint:'http://127.0.0.1:1111/v1',allowLocal:true},'k1');
 await ai.attach({schema:'adamantium.ai/v1',name:'Other',model:'m',endpoint:'http://127.0.0.1:2222/v1',allowLocal:true},'k2');

 // Default (no allowFailover): fails on P1 without ever contacting P2
 await assert.rejects(ai.chat({connectionId:p1.id,message:'Summarize',documentIds:[1],allowContext:true}),/None of your connected AI providers/);
 assert.deepEqual(calls.map(c=>c.port),[1111],'second provider was NEVER contacted without explicit allowFailover: true');

 // Explicit opt-in (allowFailover: true): allowed to fail over to P2
 const res=await ai.chat({connectionId:p1.id,message:'Summarize',documentIds:[1],allowContext:true,allowFailover:true});
 assert.equal(res.answer,'Fallback answer');
 assert.ok(calls.some(c=>c.port===2222));
});

test('A05 + A22: SSRF guard blocks private/reserved IPs, DNS rebinding to private IPs, unopted loopback, redirects, and oversized provider bodies',async t=>{
 // Private/reserved IP literals blocked at validateProfile
 for(const bad of ['https://169.254.169.254/v1','https://10.0.0.1/v1','https://192.168.1.1/v1','https://172.16.0.5/v1','https://127.0.0.2/v1','http://169.254.169.254/v1','http://example.com/v1']){
  assert.throws(()=>validateProfile({schema:'adamantium.ai/v1',name:'Bad',model:'m',endpoint:bad}),/blocked|HTTPS|loopback/i,bad);
 }
 // Loopback requires explicit allowLocal opt-in
 await assert.rejects(resolvePinnedEndpoint('http://127.0.0.1:9999/v1',{allowLocal:false}),/opt-in|allowLocal/i);
 const localPinned=await resolvePinnedEndpoint('http://127.0.0.1:9999/v1',{allowLocal:true});
 assert.equal(localPinned.address,'127.0.0.1');

 // External HTTPS host resolving to private IP is blocked
 await assert.rejects(
  resolvePinnedEndpoint('https://rebind.example/v1',{lookup:async()=>[{address:'10.0.0.5',family:4}]}),
  /Private, reserved, and local network addresses are blocked/
 );
 // External HTTPS host resolving to public IP is pinned
 const pubPinned=await resolvePinnedEndpoint('https://api.example/v1',{lookup:async()=>[{address:'93.184.216.34',family:4}]});
 assert.equal(pubPinned.address,'93.184.216.34');

 // Live loopback redirect is refused and oversized response body is capped (A22)
 const redirSrv=http.createServer((req,res)=>{res.writeHead(302,{Location:'http://169.254.169.254/latest/meta-data/'});res.end();});
 redirSrv.listen(0,'127.0.0.1');await once(redirSrv,'listening');t.after(()=>redirSrv.close());
 const aiLive=new AiWorkspace({bus:new ActivityBus(),document:()=>null,search:()=>[]});
 await assert.rejects(aiLive.attach({schema:'adamantium.ai/v1',name:'Redir',model:'m',endpoint:`http://127.0.0.1:${redirSrv.address().port}/v1`,allowLocal:true}),/Redirect/i);

 const hugeSrv=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end('{"data":[{"id":"m"}],"pad":"'+'a'.repeat(4*1024*1024+1024)+'"}');});
 hugeSrv.listen(0,'127.0.0.1');await once(hugeSrv,'listening');t.after(()=>hugeSrv.close());
 await assert.rejects(aiLive.attach({schema:'adamantium.ai/v1',name:'Huge',model:'m',endpoint:`http://127.0.0.1:${hugeSrv.address().port}/v1`,allowLocal:true}),/413|limit|provider/i);
});

test('A06: generic write token cannot write decision records, log folder, scan code, or attach model endpoints',async t=>{
 const s=await bootServer({write:true});t.after(s.stop);
 const writer=s.mint('generic-writer','write');
 const decisionTok=s.mint('decider-1','decision');
 const call=(tok,route,body)=>fetch(s.base+DOOR_BASE+route,{method:'POST',headers:{Authorization:'Bearer '+tok,'Content-Type':'application/json'},body:JSON.stringify(body)});

 assert.equal((await call(writer,'/decision',{text:'Unauthorized',topic:'Test',date:'2026-10-21'})).status,403);
 assert.equal((await call(writer,'/results',{seat:'SPOOF',body:'# Spoof',date:'2026-10-21'})).status,403);
 assert.equal((await call(writer,'/code/scan',{directory:s.vault})).status,403);
 assert.equal((await call(writer,'/model/attach',{profile:{schema:'adamantium.ai/v1',name:'X',model:'m',endpoint:'https://api.example/v1'},key:'k'})).status,403);
 assert.equal((await call(writer,'/note',{path:'Logs/2026-10-21/DECISION-X.md',body:'# Spoof',expectedHash:null})).status,403);
 assert.equal((await call(writer,'/note',{path:'DECISION-DIRECT.md',body:'# Spoof',expectedHash:null})).status,403);

 // decision-scoped token can write decision with stamped actor + tokenId, but cannot write arbitrary notes
 const ok=await call(decisionTok,'/decision',{text:'Approved by decision token',topic:'Policy',date:'2026-10-21',time:'10:00'});
 assert.equal(ok.status,200);
 const okJson=await ok.json();
 assert.equal(okJson.actor,'decider-1');
 assert.ok(okJson.tokenId);
 const onDisk=await fs.readFile(path.join(s.vault,...okJson.path.split('/')),'utf8');
 assert.match(onDisk,new RegExp(`\\[decider-1#${okJson.tokenId}\\]: Approved by decision token`));
 assert.equal((await call(decisionTok,'/note',{path:'Notes/Other.md',body:'nope',expectedHash:null})).status,403);
});

test('A08: door-cli refuses non-loopback http:// URLs before reading the token',()=>{
 assert.throws(()=>validateDoorUrl('http://remote.example.com:4173'),/cleartext HTTP/);
 assert.equal(validateDoorUrl('https://remote.example.com:4173'),'https://remote.example.com:4173');
 assert.equal(validateDoorUrl('http://127.0.0.1:4173'),'http://127.0.0.1:4173');
 // Even when token file does not exist, the cleartext HTTP check fires first
 const res=spawnSync(process.execPath,[cliScript,'door','status'],{
  env:{...process.env,ADAMANTIUM_DOOR_URL:'http://remote.example.com:4173',ADAMANTIUM_DOOR_TOKEN:'',ADAMANTIUM_DOOR_TOKEN_FILE:path.join(os.tmpdir(),'definitely-missing-token-file.token')},
  encoding:'utf8',windowsHide:true
 });
 assert.equal(res.status,1);
 assert.match(res.stderr,/cleartext HTTP/);
 assert.doesNotMatch(res.stderr,/No door token/);
});

test('A10: TokenStore uses unique temp files and enforces expiresAt during verification',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'adamantium-a10-'));
 try{
  const file=path.join(dir,'door-tokens.json');
  const store=new TokenStore(file);
  const expired=store.mint({actor:'temp-bot',scope:'read',expiresAt:new Date(Date.now()-1000).toISOString()});
  const active=store.mint({actor:'live-bot',scope:'read',expiresAt:new Date(Date.now()+60000).toISOString()});
  assert.equal(store.verify(expired.token),null,'expired token must be rejected');
  assert.equal(store.verify(active.token)?.actor,'live-bot','active token must be accepted');
  const leftover=(await fs.readdir(dir)).filter(f=>f.endsWith('.tmp')||f.endsWith('.next'));
  assert.deepEqual(leftover,[],'no leftover temp files');
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});

test('A19: packageFiles uses explicit manifest, excludes internal scripts, and has no wildcards',()=>{
 const files=packageFiles(rootDir);
 assert.ok(!files.some(f=>f.startsWith('verify/')),'verify/ excluded');
 assert.ok(!files.includes('capacity-benchmark.mjs'),'capacity-benchmark excluded');
 assert.ok(!files.includes('capacity-verify.mjs'),'capacity-verify excluded');
 assert.ok(files.includes('tests/security-hardening.test.mjs'),'security test included');
 const pkg=JSON.parse(fsSync.readFileSync(path.join(rootDir,'package.json'),'utf8'));
 assert.ok(pkg.files.every(f=>!f.includes('*')),'package.json files list has no wildcards');
});
