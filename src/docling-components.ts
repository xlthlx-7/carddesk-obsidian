import {mkdir,readFile,writeFile,rename,rm,access,lstat,statfs,readdir} from 'node:fs/promises';
import {join,resolve,isAbsolute} from 'node:path';
import {homedir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {componentCommand} from './component-process';
import {bootstrapTarget,downloadComponent,verifyArchive,unpackUv,UV_VERSION} from './component-download';
import {ProxySettings,resolveProxy} from './api-proxy';
import type {DoclingOptions} from './docling-backend';
export const COMPONENT_VERSION='docling-2.154.0-py3.12.14';
export const MODEL_REVISION='8f39ad3c0b4c58e9c2d2c84a38465abf757272d8';
export const componentStages={bootstrap:'下载安装工具',python:'准备Python运行时',packages:'安装文档解析依赖',model:'下载本地版面模型',verify:'校验组件'};
export type ComponentStage=keyof typeof componentStages;
export interface ComponentState {schemaVersion:1;version:string;status:'missing'|'installing'|'stopped'|'error'|'ready';stage?:ComponentStage;updatedAt:string;}
export function sharedComponentRoot(platform=process.platform,env=process.env,home=homedir()){
 if(platform==='darwin')return join(home,'Library','Application Support','Carddesk','components');
 if(platform==='win32')return join(env.LOCALAPPDATA||join(home,'AppData','Local'),'Carddesk','components');
 return join(env.XDG_DATA_HOME||join(home,'.local','share'),'carddesk','components');
}
const stopCheck=(signal:AbortSignal)=>{if(signal.aborted)throw Error('已停止组件准备');};
/** Machine-user scoped storage. No Vault, source document or AI account is accepted by this manager. */
export class DoclingComponents {
 private running?:AbortController;
 constructor(readonly root=sharedComponentRoot(),private proxy:()=>ProxySettings=()=>({})) {if(!isAbsolute(root)||resolve(root)===resolve('/'))throw Error('组件目录无效');}
 private runtime(){return join(this.root,COMPONENT_VERSION+'-'+process.platform+'-'+process.arch);}
 private python(){return join(this.runtime(),process.platform==='win32'?'Scripts/python.exe':'bin/python');}
 private statePath(){return join(this.root,'state-'+COMPONENT_VERSION+'-'+process.platform+'-'+process.arch+'.json');}
 options(order:DoclingOptions['order']='native'):DoclingOptions{return {python:this.python(),cache:join(this.root,'models'),order};}
 busy(){return !!this.running;}
 stop(){this.running?.abort();}
 private async persist(state:ComponentState){const tmp=join(this.root,'state-'+randomUUID()+'.tmp');try{await writeFile(tmp,JSON.stringify(state)+'\n',{mode:0o600});await rename(tmp,this.statePath());}finally{await rm(tmp,{force:true});}}
 async inspect():Promise<ComponentState>{
  try{const s=JSON.parse(await readFile(this.statePath(),'utf8')) as ComponentState;if(s.schemaVersion!==1||s.version!==COMPONENT_VERSION||!['installing','stopped','error','ready'].includes(s.status)||s.stage!==undefined&&!(s.stage in componentStages))throw Error('state');
   if(s.status==='ready'){await access(this.python());await access(join(this.root,'models','hub','models--docling-project--docling-layout-heron','snapshots',MODEL_REVISION,'model.safetensors'));}
   return s;
  }catch{return {schemaVersion:1,version:COMPONENT_VERSION,status:'missing',updatedAt:''};}
 }
 /** Each owner publishes a unique lease before checking peers; dead leases are safe to remove by exact name. */
 private async lock(){
  await mkdir(this.root,{recursive:true,mode:0o700});if((await lstat(this.root)).isSymbolicLink())throw Error('组件目录不能为符号链接');
  const dir=join(this.root,'.install-lock');await mkdir(dir,{recursive:true,mode:0o700});const name=process.pid+'-'+randomUUID()+'.lock',own=join(dir,name);
  await writeFile(own,'',{flag:'wx',mode:0o600});
  try{for(const entry of await readdir(dir)){if(entry===name)continue;const match=/^(\d+)-[a-f0-9-]+\.lock$/.exec(entry);if(!match)throw Error('组件锁记录损坏，请保留现场并检查组件目录');let alive=true;try{process.kill(Number(match[1]),0);}catch(e){if((e as NodeJS.ErrnoException).code==='ESRCH')alive=false;}if(alive)throw Error('另一个Vault正在准备组件；请在原窗口停止或等待完成，再刷新重试');await rm(join(dir,entry),{force:true});}return async()=>{await rm(own,{force:true});};}catch(e){await rm(own,{force:true});throw e;}
 }
 protected async command(executable:string,args:string[],env:NodeJS.ProcessEnv,signal:AbortSignal){return componentCommand(executable,args,this.root,env,signal);}
 protected async bootstrap(signal:AbortSignal){
  const target=bootstrapTarget(),archive=join(this.root,'uv-'+UV_VERSION+'-'+target.file),binary=join(this.root,process.platform==='win32'?'uv.exe':'uv');let data:Buffer|undefined;
  try{data=await readFile(archive);verifyArchive(data,target.sha256);}catch{data=undefined;}
  if(!data){data=await downloadComponent('https://github.com/astral-sh/uv/releases/download/'+UV_VERSION+'/'+target.file,signal,this.proxy());verifyArchive(data,target.sha256);stopCheck(signal);await writeFile(archive,data,{mode:0o600});}
  stopCheck(signal);await writeFile(binary,unpackUv(data,target.windows),{mode:0o700});return binary;
 }
 protected async availableSpace(){const s=await statfs(this.root);if(Number(s.bavail)*Number(s.bsize)<4*1024**3)throw Error('建议预留至少4GiB空间用于组件与下载缓存，请清理后重试或快速整理');}
 private async environment(){
  const env:NodeJS.ProcessEnv={};for(const k of ['PATH','HOME','USERPROFILE','LOCALAPPDATA','SYSTEMROOT','WINDIR','TMPDIR','TEMP','TMP','SSL_CERT_FILE','SSL_CERT_DIR'])if(process.env[k])env[k]=process.env[k];
  const proxy=await resolveProxy('https://huggingface.co',this.proxy());if(proxy){env.HTTP_PROXY=proxy;env.HTTPS_PROXY=proxy;}Object.assign(env,{UV_NO_CONFIG:'1',UV_NO_PROGRESS:'1',UV_PYTHON_INSTALL_DIR:join(this.root,'python'),UV_PYTHON_BIN_DIR:join(this.root,'python-bin'),UV_CACHE_DIR:join(this.root,'download-cache'),UV_PYTHON_INSTALL_BIN:'0',HF_HOME:join(this.root,'models'),HF_HUB_DISABLE_XET:'1',HF_HUB_DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1',TOKENIZERS_PARALLELISM:'false'});return env;
 }
 protected async setup(stage:ComponentStage,uv:string,env:NodeJS.ProcessEnv,signal:AbortSignal){
  if(stage==='python'){await this.command(uv,['python','install','3.12.14','--no-bin'],env,signal);await this.command(uv,['venv','--allow-existing','--managed-python','--python','3.12.14',this.runtime()],env,signal);}
  if(stage==='packages')await this.command(uv,['pip','install','--python',this.python(),...(process.platform==='darwin'?[]:['--torch-backend','cpu']),'docling==2.154.0','docling-core==2.108.0','torch==2.15.0','transformers==5.24.1'],env,signal);
  if(stage==='model')await this.command(this.python(),['-I','-c',`from huggingface_hub import snapshot_download
from pathlib import Path
p=snapshot_download('docling-project/docling-layout-heron',revision='${MODEL_REVISION}')
r=Path(p).parent.parent/'refs'/'main';r.parent.mkdir(parents=True,exist_ok=True);r.write_text('${MODEL_REVISION}')`],env,signal);
  if(stage==='verify')await this.command(this.python(),['-I','-c',`import importlib.metadata,sys
from pathlib import Path
from docling.document_converter import DocumentConverter
from huggingface_hub import snapshot_download
from safetensors import safe_open
assert sys.version_info[:3]==(3,12,14)
assert importlib.metadata.version('docling')=='2.154.0'
assert importlib.metadata.version('docling-core')=='2.108.0'
p=snapshot_download('docling-project/docling-layout-heron',revision='${MODEL_REVISION}',local_files_only=True)
with safe_open(str(Path(p)/'model.safetensors'),framework='pt',device='cpu') as f: assert len(f.keys())>0`],{...env,HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1'},signal);
 }
 async install(progress:(state:ComponentState)=>void=()=>{},signal?:AbortSignal){
  if(this.running)throw Error('组件正在准备');const c=new AbortController(),abort=()=>c.abort();this.running=c;signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();let release:(()=>Promise<void>)|undefined,state:ComponentState={schemaVersion:1,version:COMPONENT_VERSION,status:'installing',updatedAt:new Date().toISOString()};
  const commit=async()=>{state.updatedAt=new Date().toISOString();await this.persist(state);try{progress({...state});}catch{}};
  try{stopCheck(c.signal);release=await this.lock();stopCheck(c.signal);const existing=await this.inspect();if(existing.status==='ready'){try{progress(existing);}catch{}return this.options();}await this.availableSpace();const env=await this.environment();let uv='';
   for(const stage of Object.keys(componentStages) as ComponentStage[]){stopCheck(c.signal);state.stage=stage;state.status='installing';await commit();if(stage==='bootstrap')uv=await this.bootstrap(c.signal);else await this.setup(stage,uv,env,c.signal);stopCheck(c.signal);}
   state.status='ready';await commit();return this.options();
  }catch(error){if(release){state.status=c.signal.aborted?'stopped':'error';try{await commit();}catch{throw Error('组件状态无法保存，请检查目录权限和磁盘空间；未确认安装完成');}}throw error;
  }finally{signal?.removeEventListener('abort',abort);try{if(release)await release();}finally{this.running=undefined;}}
 }
}
