import * as fs from 'node:fs/promises';
import {constants} from 'node:fs';
import * as path from 'node:path';
import {homedir} from 'node:os';
import {createHash, randomUUID} from 'node:crypto';

export const PROGRAM_FILES=['main.js','manifest.json','styles.css'] as const;
type ProgramFile=typeof PROGRAM_FILES[number];
const BACKUPS='carddesk-program-backups', LOCK='.carddesk-install.lock';
const MAX_FILE=20*1024*1024;
export type InstallerFs=Pick<typeof fs,'open'|'lstat'|'realpath'|'readdir'|'mkdir'|'rename'|'unlink'>;
interface Program {bytes:Buffer;hash:string;}
type Programs=Record<ProgramFile,Program|null>;
export interface VaultChoice {path:string;name:string;configDirs:string[];current:boolean;error?:string;}
export interface InstallTarget {path:string;configDir:string;}
export interface TargetPreview extends InstallTarget {action:'install'|'repair'|'update'|'same'|'blocked';version:string;enabled:boolean|null;error?:string;recovery?:string;}
export interface InstallPreview {id:string;version:string;build:string;targets:TargetPreview[];}
export interface InstallResult extends InstallTarget {status:'installed'|'updated'|'unchanged'|'failed';message:string;backup?:string;}
interface TargetPlan {public:TargetPreview;root:string;programs:Programs;}
interface Plan {public:InstallPreview;source:Programs;targets:TargetPlan[];}
interface Receipt {schemaVersion:1;root:string;configDir:string;id:string;phase:'prepared'|'complete'|'rolled-back'|'rollback-failed';version:string;before:Record<ProgramFile,string|null>;after:Record<ProgramFile,string>;}
const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
const missing=(e:unknown)=>(e as NodeJS.ErrnoException).code==='ENOENT';
const hashMap=(files:Programs)=>Object.fromEntries(PROGRAM_FILES.map(n=>[n,files[n]?.hash??null])) as Record<ProgramFile,string|null>;
const configName=(name:string)=>{if(!name.startsWith('.')||['.','..'].includes(name)||name.length>120||/[\\/\x00-\x1f]/.test(name))throw Error('配置目录须为Vault内的单个隐藏目录名称');return name;};
const versionParts=(version:string)=>{if(typeof version!=='string'||!/^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(version))throw Error('插件版本格式无效');return version.split('.').map(Number);};
function older(a:string,b:string){const av=versionParts(a),bv=versionParts(b);for(let i=0;i<3;i++)if(av[i]!==bv[i])return av[i]<bv[i];return false;}
export function obsidianRegistry(platform:NodeJS.Platform=process.platform,home=homedir(),env:NodeJS.ProcessEnv=process.env):string {
 const p=platform==='win32'?path.win32:path.posix;
 if(platform==='darwin')return p.join(home,'Library','Application Support','obsidian','obsidian.json');
 if(platform==='win32')return p.join(env.APPDATA??p.join(home,'AppData','Roaming'),'obsidian','obsidian.json');
 return p.join(env.XDG_CONFIG_HOME??p.join(home,'.config'),'obsidian','obsidian.json');
}

/** The installer only reads/replaces three program names. User state is never copied. */
export class VaultInstaller {
 private plans=new Map<string,Plan>();
 private busy=false;
 constructor(private sourceDir:string,private currentVault:string,private io:InstallerFs=fs,private readTimeoutMs=10000){}
 private async stat(file:string){try{return await this.io.lstat(file);}catch(e){if(missing(e))return null;throw e;}}
 private async directory(dir:string,create=false):Promise<void>{
  const s=await this.stat(dir);if(!s){if(!create)throw Error('目录不存在：'+dir);try{await this.io.mkdir(dir);}catch(e){if((e as NodeJS.ErrnoException).code!=='EEXIST')throw e;}return this.directory(dir);}
  if(s.isSymbolicLink()||!s.isDirectory())throw Error('目录为链接或被文件占用，未继续：'+dir);
 }
 private async read(file:string,limit=MAX_FILE):Promise<Buffer|null>{
  let handle;try{handle=await this.io.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0));const s=await handle.stat();if(!s.isFile()||s.size>limit)throw Error('文件类型或大小不符合要求：'+file);return await handle.readFile();}
  catch(e){if(missing(e))return null;throw e;}finally{await handle?.close();}
 }
 private async programs(dir:string):Promise<Programs>{
  const out={} as Programs;for(const name of PROGRAM_FILES){const file=path.join(dir,name),s=await this.stat(file);if(s?.isSymbolicLink())throw Error('程序文件是符号链接，未继续：'+file);const bytes=await this.read(file);out[name]=bytes===null?null:{bytes,hash:digest(bytes)};}return out;
 }
 private manifest(files:Programs,required:boolean){
  if(!files['manifest.json']){if(required)throw Error('缺少接页manifest.json');return null;}
  let value;try{value=JSON.parse(files['manifest.json']!.bytes.toString('utf8'));}catch{throw Error('接页manifest.json损坏，未覆盖');}
  if(value?.id!=='carddesk')throw Error('目标目录中的插件ID不是carddesk，未覆盖');versionParts(value.version);return value as {id:string;version:string;};
 }
 private async source(){
  const source=path.resolve(this.sourceDir);await this.directory(source);if(await this.io.realpath(source)!==source)throw Error('程序来源目录包含符号链接，未继续');
  const files=await this.programs(source),manifest=this.manifest(files,true)!;if(PROGRAM_FILES.some(n=>files[n]===null)||!files['main.js']!.bytes.length)throw Error('程序来源需包含完整的三个程序文件');return {files,version:manifest.version};
 }
 async discover(registry=obsidianRegistry()):Promise<{vaults:VaultChoice[];warning:string}>{
  const paths:string[]=[];let warning='';try{const bytes=await this.read(registry,2*1024*1024);if(!bytes)throw Error('未找到Obsidian登记文件');const data=JSON.parse(bytes.toString('utf8'));if(!data.vaults||typeof data.vaults!=='object')throw Error('Vault登记格式不支持');for(const entry of Object.values(data.vaults) as {path?:unknown}[])if(typeof entry?.path==='string')paths.push(entry.path);}
  catch(e){warning='无法读取已登记Vault，可手动添加文件夹。'+String(e);}
  if(!paths.includes(this.currentVault))paths.push(this.currentVault);const vaults:VaultChoice[]=[],seen=new Set<string>();
  for(const p of paths){const choice=await this.describe(p);const key=choice.path;if(!seen.has(key)){seen.add(key);vaults.push(choice);}}
  return {vaults,warning};
 }
 async describe(value:string):Promise<VaultChoice>{
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([this.inspect(value),new Promise<VaultChoice>(resolve=>{timer=setTimeout(()=>resolve({path:path.resolve(value),name:path.basename(value),configDirs:[],current:false,error:'读取Vault目录超时；请检查系统文件访问权限、网络盘或云盘状态，再重新添加。未写入文件。'}),this.readTimeoutMs);})]);}
  finally{if(timer)clearTimeout(timer);}
 }
 private async inspect(value:string):Promise<VaultChoice>{
  const p=path.resolve(value),choice:VaultChoice={path:p,name:path.basename(p),configDirs:[],current:false};
  try{if(!path.isAbsolute(value))throw Error('请填写Vault的绝对路径');const root=await this.io.realpath(p);choice.path=root;await this.directory(root);choice.current=root===await this.io.realpath(this.currentVault);
   const entries=await this.io.readdir(root);for(const name of entries){if(!name.startsWith('.')||name==='.'||name==='..')continue;
    const dir=path.join(root,name),entry=await this.stat(dir);if(!entry||entry.isSymbolicLink()||!entry.isDirectory())continue;
    if(name==='.obsidian'||await this.stat(path.join(dir,'app.json'))||await this.stat(path.join(dir,'community-plugins.json'))||await this.stat(path.join(dir,'plugins')))choice.configDirs.push(name);
   }choice.configDirs.sort();if(!choice.configDirs.length)throw Error('未找到Obsidian配置目录；请先用Obsidian打开该文件夹');
  }catch(e){choice.error=String(e);}return choice;
 }
 private async paths(target:InstallTarget,create=false){
  if(!path.isAbsolute(target.path))throw Error('Vault路径必须为绝对路径');const root=await this.io.realpath(target.path);await this.directory(root);if(root===await this.io.realpath(this.currentVault))throw Error('当前运行库不作为安装目标');
  const config=path.join(root,configName(target.configDir));await this.directory(config);
  const plugins=path.join(config,'plugins');if(await this.stat(plugins)||create)await this.directory(plugins,create);
  const plugin=path.join(plugins,'carddesk');if(await this.stat(plugin)||create)await this.directory(plugin,create);
  return {root,config,plugins,plugin};
 }
 private async enabled(config:string):Promise<boolean|null>{try{const bytes=await this.read(path.join(config,'community-plugins.json'),1024*1024);if(!bytes)return false;const data=JSON.parse(bytes.toString('utf8'));return Array.isArray(data)?data.includes('carddesk'):null;}catch{return null;}}
 private async pending(config:string,root:string,configDir:string):Promise<string|undefined>{
  const backupRoot=path.join(config,BACKUPS);if(!await this.stat(backupRoot))return;await this.directory(backupRoot);const entries=await this.io.readdir(backupRoot);if(entries.length>2000)throw Error('程序备份数量过多，请先整理备份');
  for(const id of entries){if(!/^[a-f0-9-]{36}$/.test(id))continue;const dir=path.join(backupRoot,id);await this.directory(dir);const bytes=await this.read(path.join(dir,'receipt.json'),64000);if(!bytes)continue;let r:Receipt;try{r=JSON.parse(bytes.toString('utf8'));}catch{throw Error('更新记录损坏，请核对：'+dir);}
   if(r.root===root&&r.configDir===configDir&&['prepared','rollback-failed'].includes(r.phase))return id;
  }
 }
 async preview(targets:InstallTarget[]):Promise<InstallPreview>{
  if(this.busy)throw Error('正在更新，请等待完成');if(!targets.length||targets.length>50)throw Error('每次请选择1～50个Vault');const source=await this.source(),id=randomUUID(),publicTargets:TargetPreview[]=[],plans:TargetPlan[]=[],seen=new Set<string>();
  for(const target of targets){const row:TargetPreview={...target,action:'blocked',version:'未安装',enabled:null};let root='',files={} as Programs;
   try{const dirs=await this.paths(target);root=dirs.root;const key=root+'\0'+target.configDir;if(seen.has(key))throw Error('重复的Vault或配置目录');seen.add(key);const recovery=await this.pending(dirs.config,root,target.configDir);if(recovery){row.recovery=recovery;throw Error('上次更新未完成，请先恢复程序');}
    if(await this.stat(path.join(dirs.plugin,LOCK))){row.recovery='lock';throw Error('存在更新锁，请先关闭其他更新操作；若进程已退出，可恢复中断操作');}
    files=await this.programs(dirs.plugin);const installed=this.manifest(files,false);row.version=installed?.version??'未安装或不完整';row.enabled=await this.enabled(dirs.config);
    if(installed&&older(source.version,installed.version))throw Error('来源版本低于目标版本，已阻止降级');const present=PROGRAM_FILES.filter(n=>files[n]!==null).length;
    row.action=PROGRAM_FILES.every(n=>files[n]?.hash===source.files[n]!.hash)?'same':present===0?'install':present<3?'repair':'update';
   }catch(e){row.error=String(e);row.action='blocked';}
   publicTargets.push(row);plans.push({public:row,root,programs:files});
  }
  const view:InstallPreview={id,version:source.version,build:digest(Buffer.from(JSON.stringify(hashMap(source.files)))).slice(0,12),targets:publicTargets};this.plans.clear();this.plans.set(id,{public:view,source:source.files,targets:plans});return structuredClone(view);
 }
 private async writeNew(file:string,bytes:Buffer){const handle=await this.io.open(file,'wx',0o600);try{await handle.writeFile(bytes);await handle.sync();}finally{await handle.close();}}
 private async lockFile(file:string,value:string){
  const handle=await this.io.open(file,'wx',0o600);try{const identity=await handle.stat();try{await handle.writeFile(value);await handle.sync();}catch(error){const now=await this.stat(file).catch(()=>null);if(now&&now.ino===identity.ino&&now.dev===identity.dev)await this.io.unlink(file).catch(()=>{});throw error;}}finally{await handle.close();}
 }
 private async receipt(dir:string,value:Receipt){const tmp=path.join(dir,'receipt-'+randomUUID()+'.tmp');await this.writeNew(tmp,Buffer.from(JSON.stringify(value,null,2)+'\n'));await this.io.rename(tmp,path.join(dir,'receipt.json'));}
 private async safeParents(target:InstallTarget,root:string){const dirs=await this.paths(target);if(dirs.root!==root)throw Error('Vault实际位置已变化，请重新预览');return dirs;}
 private async rollback(target:InstallTarget,r:Receipt,backup:string){
  const failed:string[]=[];for(const name of PROGRAM_FILES){try{
   const dirs=await this.safeParents(target,r.root),file=path.join(dirs.plugin,name),now=(await this.programs(dirs.plugin))[name],old=r.before[name];if(now?.hash===old||!now&&old===null)continue;
   if(now&&now.hash!==r.after[name])throw Error('文件被其他操作修改，未覆盖');
   if(old===null){if(now)await this.io.unlink(file);}else{const bytes=await this.read(path.join(backup,name));if(!bytes||digest(bytes)!==old)throw Error('程序备份不符');const tmp=path.join(dirs.plugin,'.restore-'+randomUUID()+'.tmp');await this.writeNew(tmp,bytes);await this.io.rename(tmp,file);}
  }catch(e){failed.push(name+'：'+String(e));}}
  r.phase=failed.length?'rollback-failed':'rolled-back';await this.receipt(backup,r);if(failed.length)throw Error(failed.join('；'));
 }
 async apply(id:string,progress?:(result:InstallResult)=>void):Promise<InstallResult[]>{
  if(this.busy)throw Error('正在更新，请等待完成');const plan=this.plans.get(id);if(!plan)throw Error('预览已失效，请重新预览');this.plans.delete(id);this.busy=true;
  try{const fresh=await this.source();if(JSON.stringify(hashMap(fresh.files))!==JSON.stringify(hashMap(plan.source)))throw Error('程序来源已变化，请重新预览');const results:InstallResult[]=[];
   for(const item of plan.targets){let result:InstallResult;if(item.public.action==='blocked')result={...item.public,status:'failed',message:item.public.error??'目标不可用'};else if(item.public.action==='same'){try{const dirs=await this.safeParents(item.public,item.root);if(JSON.stringify(hashMap(await this.programs(dirs.plugin)))!==JSON.stringify(hashMap(item.programs)))throw Error('目标程序已变化，请重新预览');result={...item.public,status:'unchanged',message:'三个程序文件已一致，未写入'};}catch(e){result={...item.public,status:'failed',message:String(e)};}}else result=await this.install(item,plan.source,plan.public.version);results.push(result);progress?.(structuredClone(result));}return results;
  }finally{this.busy=false;}
 }
 private async install(item:TargetPlan,source:Programs,version:string):Promise<InstallResult>{
  const target:InstallTarget={path:item.public.path,configDir:item.public.configDir};let lock='',lockValue='',backup='',receipt:Receipt|undefined;const temps:string[]=[];
  try{let dirs=await this.safeParents(target,item.root);if(JSON.stringify(hashMap(await this.programs(dirs.plugin)))!==JSON.stringify(hashMap(item.programs)))throw Error('目标程序已变化，请重新预览');if(await this.pending(dirs.config,dirs.root,target.configDir))throw Error('存在未恢复的更新');dirs=await this.paths(target,true);
   const job=randomUUID();lock=path.join(dirs.plugin,LOCK);lockValue=JSON.stringify({pid:process.pid,id:job});await this.lockFile(lock,lockValue);
   const backupRoot=path.join(dirs.config,BACKUPS);await this.directory(backupRoot,true);backup=path.join(backupRoot,job);await this.directory(backup,true);
   for(const name of PROGRAM_FILES)if(item.programs[name])await this.writeNew(path.join(backup,name),item.programs[name]!.bytes);
   receipt={schemaVersion:1,root:dirs.root,configDir:target.configDir,id:job,phase:'prepared',version,before:hashMap(item.programs),after:hashMap(source) as Record<ProgramFile,string>};await this.receipt(backup,receipt);
   for(const name of PROGRAM_FILES){const tmp=path.join(dirs.plugin,'.update-'+job+'-'+name+'.tmp');temps.push(tmp);await this.writeNew(tmp,source[name]!.bytes);}
   for(const [i,name] of PROGRAM_FILES.entries()){dirs=await this.safeParents(target,item.root);const current=(await this.programs(dirs.plugin))[name];if((current?.hash??null)!==(item.programs[name]?.hash??null))throw Error('替换前程序发生变化：'+name);await this.io.rename(temps[i],path.join(dirs.plugin,name));}
   if(JSON.stringify(hashMap(await this.programs(dirs.plugin)))!==JSON.stringify(hashMap(source)))throw Error('更新后校验不一致');receipt.phase='complete';await this.receipt(backup,receipt);
   return {...target,status:item.public.action==='install'?'installed':'updated',message:item.public.enabled?'程序已更新；请重新启动目标Vault以加载新版本':'程序已安装/更新；在目标Vault的第三方插件设置中启用接页',backup};
  }catch(e){let message=String(e);if(receipt){try{await this.rollback(target,receipt,backup);message+='；已恢复原程序文件';}catch(rollback){message+='；自动恢复未完成：'+String(rollback);}}return {...target,status:'failed',message,backup:backup||undefined};}
  finally{for(const tmp of temps)await this.io.unlink(tmp).catch(()=>{});if(lock&&lockValue){const bytes=await this.read(lock,64000).catch(()=>null);if(bytes?.toString('utf8')===lockValue)await this.io.unlink(lock).catch(()=>{});}}
 }
 async recover(target:InstallTarget):Promise<void>{
  if(this.busy)throw Error('正在更新，请等待完成');this.busy=true;try{const dirs=await this.paths(target);const lockFile=path.join(dirs.plugin,LOCK),lock=await this.read(lockFile,64000);if(lock){let owner;try{owner=JSON.parse(lock.toString('utf8'));}catch{throw Error('更新锁损坏，请先人工核对：'+lockFile);}if(!Number.isSafeInteger(owner.pid)||owner.pid<1)throw Error('更新锁的进程身份无效');let alive=true;try{process.kill(owner.pid,0);}catch(e){if((e as NodeJS.ErrnoException).code==='ESRCH')alive=false;}if(alive)throw Error('更新进程仍在运行，请等待或退出对应Obsidian窗口');}
   const id=await this.pending(dirs.config,dirs.root,target.configDir);if(id){const backup=path.join(dirs.config,BACKUPS,id),bytes=await this.read(path.join(backup,'receipt.json'),64000);const r=JSON.parse(bytes!.toString('utf8')) as Receipt;
    if(!r.before||!r.after||r.schemaVersion!==1||r.id!==id||r.root!==dirs.root||r.configDir!==target.configDir||PROGRAM_FILES.some(n=>!(r.before[n]===null||/^[a-f0-9]{64}$/.test(r.before[n]!))||!/^[a-f0-9]{64}$/.test(r.after[n])))throw Error('恢复记录无效，未写程序');await this.rollback(target,r,backup);
   }else if(!lock)throw Error('没有需要恢复的更新');
   if(lock)await this.io.unlink(lockFile);this.plans.clear();
  }finally{this.busy=false;}
 }
}
