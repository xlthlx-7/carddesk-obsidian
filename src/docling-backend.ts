import {spawn,ChildProcessWithoutNullStreams} from 'node:child_process';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {isAbsolute,join} from 'node:path';
import {DOCLING_SCRIPT} from './docling-script';
export interface DoclingOptions {cache?:string;python:string;order:'native'|'single-column';}
/** Pass only the selected PDF copy; do not pass Vault paths or service credentials. */
export async function runDocling(data:ArrayBuffer,options:DoclingOptions,signal:AbortSignal,timeoutMs=600000):Promise<unknown>{
 if(!isAbsolute(options.python)||options.python.length>1000||/[\x00-\x1f]/.test(options.python))throw Error('请填写已安装Docling的Python可执行文件绝对路径，不填命令参数');
 if(options.cache&&(!isAbsolute(options.cache)||options.cache.length>1000||/[\x00-\x1f]/.test(options.cache)))throw Error('模型缓存目录需为绝对路径');
 if(!data.byteLength||data.byteLength>30000000)throw Error('PDF需为1字节～30MB');if(signal.aborted)throw Error('已停止');
 const dir=await mkdtemp(join(tmpdir(),'carddesk-docling-'));let child:ChildProcessWithoutNullStreams|undefined;let result:unknown;
 try{
  const input=join(dir,'material.pdf');await writeFile(input,new Uint8Array(data),{mode:0o600});if(signal.aborted)throw Error('已停止');
  // Restrict inherited environment to Python/runtime/cache needs; no service keys or proxy credentials.
  const env:NodeJS.ProcessEnv={};for(const k of ['PATH','HOME','USERPROFILE','SYSTEMROOT','WINDIR','TMPDIR','TEMP','TMP','HF_HOME','XDG_CACHE_HOME'])if(process.env[k])env[k]=process.env[k];if(options.cache)env.HF_HOME=options.cache;Object.assign(env,{HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',HF_HUB_DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1',TOKENIZERS_PARALLELISM:'false'});
  child=spawn(options.python,['-I','-c',DOCLING_SCRIPT,input],{cwd:dir,env,shell:false,detached:process.platform!=='win32',stdio:['pipe','pipe','pipe']});
  const p=child;await new Promise<void>((resolve,reject)=>{
   let size=0;const parts:Buffer[]=[];let failure:Error|undefined,closed=false,killTimer:ReturnType<typeof setTimeout>|undefined;
   const kill=(hard=false)=>{try{if(process.platform!=='win32'&&p.pid)process.kill(-p.pid,hard?'SIGKILL':'SIGTERM');else p.kill(hard?'SIGKILL':'SIGTERM');}catch{}};
   const stop=(error:Error)=>{if(failure)return;failure=error;kill();killTimer=setTimeout(()=>kill(true),1500);};
   const abort=()=>stop(Error('已停止；Docling解析未完成，下次继续将重新解析；原有提取结果保留'));
   const timer=setTimeout(()=>stop(Error('Docling解析超时，原有提取结果保留；可缩小PDF或改用默认提取')),timeoutMs);
   const clean=()=>{closed=true;clearTimeout(timer);if(killTimer)clearTimeout(killTimer);signal.removeEventListener('abort',abort);};
   signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
   p.stdin.end();p.stdout.on('data',(b:Buffer)=>{size+=b.length;if(size>20000000)stop(Error('Docling结果超过20MB，请缩小材料'));else parts.push(b);});
   // Drain diagnostics, never persist stderr: third-party logs may contain text or local file paths.
   p.stderr.on('data',()=>{});
   p.on('error',()=>{clean();reject(failure??Error('无法启动Docling，请检查Python路径、本地依赖和已下载模型'));});
   p.on('close',code=>{if(closed)return;if(failure)kill(true);clean();if(failure){reject(failure);return;}if(code!==0){reject(Error('Docling本地解析失败；请检查依赖、缓存模型与PDF格式；未自动联网下载，可改用默认提取'));return;}try{result=JSON.parse(Buffer.concat(parts).toString('utf8'));resolve();}catch{reject(Error('Docling返回的结构数据无效'));}});
  });return result;
 }finally{await rm(dir,{recursive:true,force:true});}
}
