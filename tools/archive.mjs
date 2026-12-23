// Keeps the archive pages out of the public repository in readable form.
//
//   node tools/archive.mjs key            create the local key (once)
//   node tools/archive.mjs lock           encrypt Family/ into archive/
//   node tools/archive.mjs check          confirm archive/ matches Family/
//   node tools/archive.mjs build <folder> assemble the whole site, unlocked
//
// The key comes from ARCHIVE_KEY (GitHub Actions secret) or _internal/archive.key.
// Never print file names here. The Actions log is public.
import {createCipheriv,createDecipheriv,createHmac,hkdfSync,randomBytes} from 'node:crypto';
import {copyFileSync,existsSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {dirname,join,relative,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const source=join(root,'Family'),locked=join(root,'archive'),keyFile=join(root,'_internal','archive.key');
const VERSION=1,NONCE=12,TAG=16;
const stop=message=>{console.error(message);process.exit(1);};

function keys(){
  const text=(process.env.ARCHIVE_KEY||(existsSync(keyFile)?readFileSync(keyFile,'utf8'):'')).trim();
  const main=Buffer.from(text,'base64');
  if(main.length!==32)stop('The archive key is missing or malformed.');
  const part=use=>Buffer.from(hkdfSync('sha256',main,'',use,32));
  return {data:part('archive data'),name:part('archive name'),nonce:part('archive nonce')};
}
const hmac=(key,...parts)=>{
  const h=createHmac('sha256',key);
  for(const part of parts)h.update(part);
  return h.digest();
};

function sourceFiles(){
  if(!existsSync(source))stop('Family/ is not on this computer.');
  return readdirSync(source,{recursive:true,withFileTypes:true})
    .filter(f=>f.isFile()&&!/^(\.DS_Store|Thumbs\.db|desktop\.ini)$|\.tmp$/i.test(f.name))
    .map(f=>relative(source,join(f.parentPath,f.name)).split(sep).join('/')).sort();
}

// The same file always locks to the same bytes, so only real edits show up in
// a commit. The nonce is a keyed hash of the content, so it never repeats for
// different content.
function lockFile(k,path){
  const name=Buffer.from(path),size=Buffer.alloc(2);
  size.writeUInt16BE(name.length);
  const plain=Buffer.concat([size,name,readFileSync(join(source,path))]);
  const nonce=hmac(k.nonce,plain).subarray(0,NONCE);
  const cipher=createCipheriv('aes-256-gcm',k.data,nonce);
  const body=Buffer.concat([cipher.update(plain),cipher.final()]);
  return {file:hmac(k.name,name).toString('hex').slice(0,32)+'.bin',
    bytes:Buffer.concat([Buffer.from([VERSION]),nonce,cipher.getAuthTag(),body])};
}

function unlockFile(k,bytes){
  if(bytes[0]!==VERSION)stop('A locked file has an unknown format.');
  const decipher=createDecipheriv('aes-256-gcm',k.data,bytes.subarray(1,1+NONCE),{authTagLength:TAG});
  decipher.setAuthTag(bytes.subarray(1+NONCE,1+NONCE+TAG));
  let plain;
  try{plain=Buffer.concat([decipher.update(bytes.subarray(1+NONCE+TAG)),decipher.final()]);}
  catch{stop('A locked file did not open. The key is wrong or the file is damaged.');}
  const end=2+plain.readUInt16BE(0),path=plain.toString('utf8',2,end);
  if(!path||path.startsWith('/')||/\\|:/.test(path)||path.split('/').includes('..'))stop('A locked file has an unsafe path.');
  return {path,content:plain.subarray(end)};
}

const lockedFiles=()=>existsSync(locked)?readdirSync(locked).filter(f=>f.endsWith('.bin')):[];

function lock(){
  const k=keys(),keep=new Set();
  let changed=0,removed=0;
  mkdirSync(locked,{recursive:true});
  for(const path of sourceFiles()){
    const {file,bytes}=lockFile(k,path),out=join(locked,file);
    keep.add(file);
    if(existsSync(out)&&readFileSync(out).equals(bytes))continue;
    writeFileSync(out,bytes);
    changed++;
  }
  if(!keep.size)stop('Family/ is empty. Nothing was locked.');
  for(const file of lockedFiles())if(!keep.has(file)){rmSync(join(locked,file));removed++;}
  console.log(`${keep.size} files locked, ${changed} written, ${removed} removed.`);
}

function check(){
  const k=keys(),expected=sourceFiles().map(path=>lockFile(k,path)),names=new Set(expected.map(e=>e.file));
  const stale=expected.filter(({file,bytes})=>!existsSync(join(locked,file))||!readFileSync(join(locked,file)).equals(bytes)).length;
  const extra=lockedFiles().filter(file=>!names.has(file)).length;
  if(stale||extra)stop(`${stale} files need locking and ${extra} are left over. Run: node tools/archive.mjs lock`);
  console.log(`${expected.length} locked files are up to date.`);
}

// Files that belong to the repository and not to the website.
const housekeeping=/^(\.git|\.github\/|tools\/|archive\/|Family\/|AGENTS\.md$|CLAUDE\.md$|README\.md$|CNAME$|family-redirect\.html$)/;

function build(target){
  if(!target)stop('Name an output folder.');
  const out=resolve(target);
  if(existsSync(out)&&readdirSync(out).length)stop('The output folder is not empty.');
  const put=(path,content)=>{
    const file=join(out,path);
    mkdirSync(dirname(file),{recursive:true});
    if(content===undefined)copyFileSync(join(root,path),file);
    else writeFileSync(file,content);
  };
  const pages=execFileSync('git',['ls-files','-z'],{cwd:root,maxBuffer:1<<26}).toString().split('\0')
    .filter(path=>path&&!housekeeping.test(path));
  for(const path of pages)put(path);
  const k=keys(),files=lockedFiles();
  if(!files.length)stop('There are no locked files.');
  for(const file of files){
    const {path,content}=unlockFile(k,readFileSync(join(locked,file)));
    put('Family/'+path,content);
  }
  // Pages is case-sensitive, so the lowercase address needs its own page.
  // Windows treats both folders as one, so a local build leaves it out.
  if(existsSync(join(out,'family')))console.log('Skipped the lowercase address on this computer.');
  else put('family/index.html',readFileSync(join(root,'family-redirect.html'),'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/,''));
  console.log(`${pages.length} site files and ${files.length} archive files.`);
}

function key(){
  if(existsSync(keyFile))stop('A key already exists. It was left alone.');
  mkdirSync(dirname(keyFile),{recursive:true});
  writeFileSync(keyFile,randomBytes(32).toString('base64')+'\n',{flag:'wx'});
  console.log('Key saved to _internal/archive.key.');
}

const [command,target]=process.argv.slice(2);
const run={key,lock,check,build:()=>build(target)}[command];
if(!run)stop('Use key, lock, check or build <folder>.');
run();
