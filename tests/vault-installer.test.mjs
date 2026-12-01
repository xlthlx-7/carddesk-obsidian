import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
const out=await build({entryPoints:['src/vault-installer.ts'],bundle:true,write:false,format:'esm',platform:'node'});
const {VaultInstaller,PROGRAM_FILES,obsidianRegistry}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'));
const hash=b=>createHash('sha256').update(b).digest('hex');
async function fixture(t){
 const base=await fs.mkdtemp(path.join(await fs.realpath(tmpdir()),'carddesk-installer-'));t.after(()=>fs.rm(base,{recursive:true,force:true}));const current=path.join(base,'Current'),source=path.join(current,'.obsidian','plugins','carddesk');await fs.mkdir(source,{recursive:true});
 const programs={'main.js':Buffer.from('// current build\n'),'manifest.json':Buffer.from(JSON.stringify({id:'carddesk',version:'0.5.0'})),'styles.css':Buffer.from('.carddesk {color: red;}')};
 for(const [name,bytes]of Object.entries(programs))await fs.writeFile(path.join(source,name),bytes);
 async function vault(name,version='0.3.4',configDir='.obsidian'){
  const root=path.join(base,name),config=path.join(root,configDir),plugin=path.join(config,'plugins','carddesk');await fs.mkdir(plugin,{recursive:true});
  const files={['notes/保留.md']:'笔记不可覆盖',['Carddesk/tasks/job.json']:'{"id":"keep-task"}',['Sources/Carddesk/source.md']:'来源保留', [configDir+'/community-plugins.json']:'["carddesk","other"]',[configDir+'/workspace.json']:'{"layout":"keep"}',[configDir+'/plugins/other/main.js']:'other plugin',[configDir+'/plugins/carddesk/data.json']:'{"config":"keep","agent":{"sessions":["chat"]},"paths":["path"],"drafts":["draft"]}'};
  for(const [name,body]of Object.entries(files)){const file=path.join(root,name);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,body);}
  if(version)for(const name of PROGRAM_FILES)await fs.writeFile(path.join(plugin,name),name==='manifest.json'?JSON.stringify({id:'carddesk',version}):'old '+name);
  return {path:root,configDir,plugin,config};
 }
 return {base,current,source,programs,vault,installer:(io=fs)=>new VaultInstaller(source,current,io)};
}
async function snapshot(root){const result={};async function walk(dir){for(const e of await fs.readdir(dir,{withFileTypes:true})){const file=path.join(dir,e.name);if(e.isDirectory())await walk(file);else if(e.isFile())result[path.relative(root,file)]=hash(await fs.readFile(file));}}await walk(root);return result;}
async function assertKept(root,before,configDir='.obsidian'){const after=await snapshot(root);for(const [name,digest]of Object.entries(before))if(!PROGRAM_FILES.some(p=>name===configDir+'/plugins/carddesk/'+p))assert.equal(after[name],digest,name+' must stay unchanged');}
async function assertPrograms(plugin,expected){for(const name of PROGRAM_FILES)assert.deepEqual(await fs.readFile(path.join(plugin,name)),expected[name],name);}

test('discovers registered vaults, deduplicates paths, identifies current vault and lists custom profiles',async t=>{
 const f=await fixture(t),a=await f.vault('中文库');await fs.mkdir(path.join(a.path,'.reading-profile'));await fs.writeFile(path.join(a.path,'.reading-profile','app.json'),'{}');const registry=path.join(f.base,'registry.json');const bytes=JSON.stringify({vaults:{a:{path:a.path},b:{path:a.path},c:{path:f.current},gone:{path:path.join(f.base,'missing')}}});await fs.writeFile(registry,bytes);
 const result=await f.installer().discover(registry);assert.equal(result.vaults.length,3);assert.deepEqual(result.vaults.find(v=>v.path===a.path).configDirs,['.obsidian','.reading-profile']);assert.equal(result.vaults.find(v=>v.path===f.current).current,true);assert.ok(result.vaults.find(v=>v.name==='missing').error);assert.equal(await fs.readFile(registry,'utf8'),bytes);
 await fs.writeFile(registry,'broken');assert.match((await f.installer().discover(registry)).warning,/手动添加/);assert.equal((await f.installer().describe(a.path)).error,undefined);
 assert.ok(obsidianRegistry('darwin','/Users/me',{}).endsWith('Library/Application Support/obsidian/obsidian.json'));assert.equal(obsidianRegistry('linux','/home/me',{XDG_CONFIG_HOME:'/settings'}),'/settings/obsidian/obsidian.json');assert.equal(obsidianRegistry('win32','C:\\Users\\me',{APPDATA:'D:\\Settings'}),'D:\\Settings\\obsidian\\obsidian.json');
});
test('preview does not write files; multi-vault install/update only replaces programs and leaves state alone',async t=>{
 const f=await fixture(t),a=await f.vault('A'),b=await f.vault('B',null),beforeA=await snapshot(a.path),beforeB=await snapshot(b.path),opened=[];const io={...fs,open:async(file,...args)=>{opened.push(String(file));return fs.open(file,...args);}};const installer=f.installer(io),plan=await installer.preview([a,b]);assert.deepEqual(plan.targets.map(t=>t.action),['update','install']);assert.deepEqual(await snapshot(a.path),beforeA);assert.deepEqual(await snapshot(b.path),beforeB);
 const results=await installer.apply(plan.id);assert.deepEqual(results.map(r=>r.status),['updated','installed']);await assertPrograms(a.plugin,f.programs);await assertPrograms(b.plugin,f.programs);await assertKept(a.path,beforeA);await assertKept(b.path,beforeB);assert.ok(opened.every(p=>!p.endsWith('/data.json')&&!p.includes('/Carddesk/tasks/')&&!p.includes('/notes/')));
 assert.deepEqual((await fs.readdir(results[0].backup)).sort(),['main.js','manifest.json','receipt.json','styles.css']);assert.deepEqual((await fs.readdir(results[1].backup)).sort(),['receipt.json']);assert.ok(!await fs.lstat(path.join(a.plugin,'.carddesk-install.lock')).catch(()=>null));
});
test('same version uses content hashes and an identical build is a true no-op',async t=>{
 const f=await fixture(t),a=await f.vault('A','0.5.0'),installer=f.installer();let plan=await installer.preview([a]);assert.equal(plan.targets[0].action,'update');await installer.apply(plan.id);const before=await snapshot(a.path);plan=await installer.preview([a]);assert.equal(plan.targets[0].action,'same');assert.equal((await installer.apply(plan.id))[0].status,'unchanged');assert.deepEqual(await snapshot(a.path),before);
});
test('custom config is respected and the default profile stays untouched',async t=>{
 const f=await fixture(t),a=await f.vault('A','0.3.4','.reading-profile');await fs.mkdir(path.join(a.path,'.obsidian'));await fs.writeFile(path.join(a.path,'.obsidian','app.json'),'default remains');const before=await snapshot(a.path),installer=f.installer(),plan=await installer.preview([a]);await installer.apply(plan.id);await assertPrograms(a.plugin,f.programs);await assertKept(a.path,before,a.configDir);assert.equal(await fs.readFile(path.join(a.path,'.obsidian','app.json'),'utf8'),'default remains');
});
test('blocks current vault, path escape, downgrade, malformed or different plugin manifests without blocking valid targets',async t=>{
 const f=await fixture(t),future=await f.vault('future','0.6.0'),wrong=await f.vault('wrong'),broken=await f.vault('broken'),good=await f.vault('good');await fs.writeFile(path.join(wrong.plugin,'manifest.json'),'{"id":"other","version":"0.3.4"}');await fs.writeFile(path.join(broken.plugin,'manifest.json'),'broken');const before=await Promise.all([future,wrong,broken].map(v=>snapshot(v.path)));const installer=f.installer(),plan=await installer.preview([{path:f.current,configDir:'.obsidian'},{path:good.path,configDir:'../outside'},future,wrong,broken,good]);assert.deepEqual(plan.targets.map(t=>t.action),['blocked','blocked','blocked','blocked','blocked','update']);const results=await installer.apply(plan.id);assert.equal(results.at(-1).status,'updated');for(const [i,v]of [future,wrong,broken].entries())assert.deepEqual(await snapshot(v.path),before[i]);
});
test('source or target changes after preview are rejected before overwriting program files',async t=>{
 const f=await fixture(t),a=await f.vault('A'),before=await snapshot(a.path),installer=f.installer();let plan=await installer.preview([a]);await fs.writeFile(path.join(f.source,'main.js'),'changed source');await assert.rejects(installer.apply(plan.id),/来源已变化/);assert.deepEqual(await snapshot(a.path),before);await fs.writeFile(path.join(f.source,'main.js'),f.programs['main.js']);plan=await installer.preview([a]);await fs.writeFile(path.join(a.plugin,'main.js'),'changed target');const result=await installer.apply(plan.id);assert.equal(result[0].status,'failed');assert.match(result[0].message,/目标程序已变化/);assert.equal(await fs.readFile(path.join(a.plugin,'main.js'),'utf8'),'changed target');await assert.rejects(installer.apply(plan.id),/失效/);
});
test('symlinked directories, program files and backup roots cannot redirect writes',async t=>{
 const f=await fixture(t),a=await f.vault('A'),external=path.join(f.base,'external');await fs.mkdir(external);await fs.writeFile(path.join(external,'keep'),'private');await fs.unlink(path.join(a.plugin,'main.js'));await fs.symlink(path.join(external,'keep'),path.join(a.plugin,'main.js'));let plan=await f.installer().preview([a]);assert.equal(plan.targets[0].action,'blocked');assert.equal(await fs.readFile(path.join(external,'keep'),'utf8'),'private');await fs.unlink(path.join(a.plugin,'main.js'));await fs.writeFile(path.join(a.plugin,'main.js'),'old');await fs.symlink(external,path.join(a.config,'carddesk-program-backups'));plan=await f.installer().preview([a]);assert.equal(plan.targets[0].action,'blocked');assert.deepEqual(await fs.readdir(external),['keep']);
 const b=await f.vault('B');await fs.rm(path.join(b.config,'plugins'),{recursive:true});await fs.symlink(external,path.join(b.config,'plugins'));assert.equal((await f.installer().preview([b])).targets[0].action,'blocked');
});
test('mid-replacement failure rolls all three programs back and retains configuration and backup',async t=>{
 const f=await fixture(t),a=await f.vault('A'),before=await snapshot(a.path),old={};for(const n of PROGRAM_FILES)old[n]=await fs.readFile(path.join(a.plugin,n));let fail=true;const io={...fs,rename:async(from,to)=>{if(fail&&String(from).includes('.update-')&&path.basename(to)==='manifest.json'){fail=false;throw Error('模拟替换失败');}return fs.rename(from,to);}};const installer=f.installer(io),plan=await installer.preview([a]),results=await installer.apply(plan.id);assert.equal(results[0].status,'failed');assert.match(results[0].message,/已恢复原程序/);await assertPrograms(a.plugin,old);await assertKept(a.path,before);assert.equal(JSON.parse(await fs.readFile(path.join(results[0].backup,'receipt.json'),'utf8')).phase,'rolled-back');assert.ok((await fs.readdir(a.plugin)).every(n=>!n.endsWith('.tmp')&&n!=='.carddesk-install.lock'));
});
test('a backup write failure happens before any replacement and a retry remains possible',async t=>{
 const f=await fixture(t),a=await f.vault('A'),before=await snapshot(a.path);let fail=true;const io={...fs,open:async(file,...args)=>{if(fail&&String(file).includes('/carddesk-program-backups/')&&String(file).endsWith('/styles.css')){fail=false;throw Error('备份失败');}return fs.open(file,...args);}};const installer=f.installer(io),plan=await installer.preview([a]);assert.equal((await installer.apply(plan.id))[0].status,'failed');for(const [name,digest]of Object.entries(before))assert.equal((await snapshot(a.path))[name],digest);const retry=await installer.preview([a]);assert.equal((await installer.apply(retry.id))[0].status,'updated');
});
test('locks are never stolen from a live process; dead-process locks can be explicitly recovered',async t=>{
 const f=await fixture(t),a=await f.vault('A'),lock=path.join(a.plugin,'.carddesk-install.lock'),installer=f.installer();const bytes=JSON.stringify({pid:process.pid,id:'another-job'});await fs.writeFile(lock,bytes);let plan=await installer.preview([a]);assert.equal(plan.targets[0].action,'blocked');assert.equal(plan.targets[0].recovery,'lock');await installer.apply(plan.id);assert.equal(await fs.readFile(lock,'utf8'),bytes);await assert.rejects(installer.recover(a),/进程仍在运行/);await fs.writeFile(lock,JSON.stringify({pid:2147483647,id:'dead'}));await installer.recover(a);assert.equal(await fs.lstat(lock).catch(()=>null),null);
});
test('pending receipts restore partial programs, but refuse to overwrite concurrent edits',async t=>{
 const f=await fixture(t),a=await f.vault('A'),installer=f.installer(),first=await installer.preview([a]),done=(await installer.apply(first.id))[0],receiptFile=path.join(done.backup,'receipt.json'),r=JSON.parse(await fs.readFile(receiptFile,'utf8'));r.phase='prepared';await fs.writeFile(receiptFile,JSON.stringify(r));const plan=await installer.preview([a]);assert.equal(plan.targets[0].action,'blocked');assert.ok(plan.targets[0].recovery);await installer.recover(a);assert.equal(await fs.readFile(path.join(a.plugin,'main.js'),'utf8'),'old main.js');
 r.phase='prepared';await fs.writeFile(receiptFile,JSON.stringify(r));await fs.writeFile(path.join(a.plugin,'main.js'),'user edited program');await assert.rejects(installer.recover(a),/其他操作修改/);assert.equal(await fs.readFile(path.join(a.plugin,'main.js'),'utf8'),'user edited program');assert.equal(JSON.parse(await fs.readFile(receiptFile,'utf8')).phase,'rollback-failed');
});
test('incomplete installations are repaired while rollback removes only newly created program files',async t=>{
 const f=await fixture(t),a=await f.vault('A',null);await fs.writeFile(path.join(a.plugin,'main.js'),'partial main');let fail=true;const io={...fs,rename:async(from,to)=>{if(fail&&String(from).includes('.update-')&&path.basename(to)==='styles.css'){fail=false;throw Error('停止');}return fs.rename(from,to);}};const installer=f.installer(io),plan=await installer.preview([a]);assert.equal(plan.targets[0].action,'repair');const result=(await installer.apply(plan.id))[0];assert.equal(result.status,'failed');assert.equal(await fs.readFile(path.join(a.plugin,'main.js'),'utf8'),'partial main');assert.equal(await fs.lstat(path.join(a.plugin,'manifest.json')).catch(()=>null),null);assert.equal(await fs.lstat(path.join(a.plugin,'styles.css')).catch(()=>null),null);assert.match(await fs.readFile(path.join(a.plugin,'data.json'),'utf8'),/keep/);
});
test('missing source programs and non-vault/manual relative paths never create target directories',async t=>{
 const f=await fixture(t),a=await f.vault('A'),before=await snapshot(a.path);await fs.unlink(path.join(f.source,'styles.css'));await assert.rejects(f.installer().preview([a]),/完整的三个/);assert.deepEqual(await snapshot(a.path),before);assert.ok((await f.installer().describe('relative/path')).error);const non=path.join(f.base,'not-vault');await fs.mkdir(non);assert.match((await f.installer().describe(non)).error,/未找到/);
});

test('an identical target changed after preview is reported stale rather than falsely current',async t=>{
 const f=await fixture(t),a=await f.vault('A'),installer=f.installer();let plan=await installer.preview([a]);await installer.apply(plan.id);plan=await installer.preview([a]);assert.equal(plan.targets[0].action,'same');await fs.writeFile(path.join(a.plugin,'main.js'),'external change');const results=await installer.apply(plan.id);assert.equal(results[0].status,'failed');assert.match(results[0].message,/已变化/);assert.equal(await fs.readFile(path.join(a.plugin,'main.js'),'utf8'),'external change');
});

test('a partial lock write is cleaned up without touching program or user state',async t=>{
 const f=await fixture(t),a=await f.vault('A'),before=await snapshot(a.path);const io={...fs,open:async(file,...args)=>{const h=await fs.open(file,...args);if(String(file).endsWith('/.carddesk-install.lock')&&args[0]==='wx')return {stat:h.stat.bind(h),readFile:h.readFile.bind(h),sync:h.sync.bind(h),close:h.close.bind(h),writeFile:async value=>{await h.writeFile(String(value).slice(0,5));throw Error('锁记录写入失败');}};return h;}};const installer=f.installer(io),plan=await installer.preview([a]);const result=await installer.apply(plan.id);assert.equal(result[0].status,'failed');assert.deepEqual(await snapshot(a.path),before);assert.equal((await f.installer().preview([a])).targets[0].action,'update');
});
test('a stalled read-only directory inspection returns an actionable error without writing',async t=>{
 const f=await fixture(t),target=await f.vault('stalled'),before=await snapshot(target.path);const io={...fs,readdir:async(file,...args)=>String(file)===target.path?new Promise(()=>{}):fs.readdir(file,...args)};
 const installer=new VaultInstaller(f.source,f.current,io,15),choice=await installer.describe(target.path);assert.match(choice.error,/读取Vault目录超时/);assert.match(choice.error,/未写入文件/);assert.deepEqual(await snapshot(target.path),before);
});
