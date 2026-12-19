import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {deflateRawSync} from 'node:zlib';

const PRIVATE_PATTERN=/TEAM-CONNECTION|RELEASE-VERIFICATION|live\.integration|\.patch$|\.sqlite|\.log$|^verify\/|^capacity-(benchmark|verify)\.mjs$/;

function verifyContainedFile(rootReal,name){
 if(typeof name!=='string'||!name||name.includes('*')||name.includes('?')||name.endsWith('/')||path.isAbsolute(name))throw Error('Package manifest must list explicit relative files only: '+name);
 const parts=name.split('/');
 if(parts.some(p=>!p||p==='.'||p==='..'||p.startsWith('.')||p==='node_modules'||p.includes('\\')))throw Error('Private or invalid package path refused: '+name);
 if(PRIVATE_PATTERN.test(name))throw Error('Private package file refused: '+name);
 let current=rootReal;
 for(let i=0;i<parts.length;i++){
  current=path.join(current,parts[i]);
  let st;try{st=fs.lstatSync(current);}catch{throw Error('Missing allowlisted file: '+name);}
  if(st.isSymbolicLink())throw Error('Package symlink refused: '+name);
  if(i<parts.length-1&&!st.isDirectory())throw Error('Invalid directory in package path: '+name);
  if(i===parts.length-1&&!st.isFile())throw Error('Missing allowlisted file: '+name);
 }
 const resolved=fs.realpathSync(current),rel=path.relative(rootReal,resolved);
 if(rel.startsWith('..')||path.isAbsolute(rel))throw Error('Package path escapes root: '+name);
 return name;
}

export function packageFiles(root){
 const rootReal=fs.realpathSync(root);
 const packageInfo=JSON.parse(fs.readFileSync(path.join(rootReal,'package.json'),'utf8'));
 if(!Array.isArray(packageInfo.files))throw Error('package.json must contain an explicit files array.');
 const files=['package.json','package-lock.json',...packageInfo.files];
 return [...new Set(files)].sort().map(name=>verifyContainedFile(rootReal,name));
}

export function buildZip(root,files){
 const table=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
 const locals=[],central=[];let offset=0;
 for(const file of files){
  const name=Buffer.from(file),raw=fs.readFileSync(path.join(root,file)),data=deflateRawSync(raw);
  let crc=0xffffffff;for(const b of raw)crc=table[(crc^b)&255]^(crc>>>8);crc=(crc^0xffffffff)>>>0;
  const l=Buffer.alloc(30);l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt16LE(0x800,6);l.writeUInt16LE(8,8);l.writeUInt16LE(33,12);l.writeUInt32LE(crc,14);l.writeUInt32LE(data.length,18);l.writeUInt32LE(raw.length,22);l.writeUInt16LE(name.length,26);
  const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x800,8);c.writeUInt16LE(8,10);c.writeUInt16LE(33,14);c.writeUInt32LE(crc,16);c.writeUInt32LE(data.length,20);c.writeUInt32LE(raw.length,24);c.writeUInt16LE(name.length,28);c.writeUInt32LE(offset,42);
  locals.push(l,name,data);central.push(c,name);offset+=l.length+name.length+data.length;
 }
 const directory=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);
 return Buffer.concat([...locals,directory,end]);
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const root=path.dirname(fileURLToPath(import.meta.url));
 const packageInfo=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
 const files=packageFiles(root),output=path.resolve(process.argv[2]||`Adamantium-${packageInfo.version}-door.zip`);
 fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,buildZip(root,files));
 console.log(JSON.stringify({output,files:files.length,bytes:fs.statSync(output).size}));
}
