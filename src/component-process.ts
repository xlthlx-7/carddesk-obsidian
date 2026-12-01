import {spawn} from 'node:child_process';
export async function componentCommand(executable:string,args:string[],cwd:string,env:NodeJS.ProcessEnv,signal:AbortSignal,timeoutMs=1800000):Promise<string>{
 if(signal.aborted)throw Error('已停止组件准备');
 return new Promise((resolve,reject)=>{
  const p=spawn(executable,args,{cwd,env,shell:false,detached:process.platform!=='win32',stdio:['ignore','pipe','pipe']});
  let error:Error|undefined,done=false,output='',killTimer:ReturnType<typeof setTimeout>|undefined;
  const kill=(hard=false)=>{try{if(process.platform!=='win32'&&p.pid)process.kill(-p.pid,hard?'SIGKILL':'SIGTERM');else p.kill(hard?'SIGKILL':'SIGTERM');}catch{}};
  const stop=(cause:Error)=>{if(error)return;error=cause;kill();killTimer=setTimeout(()=>kill(true),1500);};
  const abort=()=>stop(Error('已停止组件准备；保留已下载缓存，可手动重试'));
  const timer=setTimeout(()=>stop(Error('组件准备超时；检查网络或代理后重试')),timeoutMs);
  const clean=()=>{done=true;clearTimeout(timer);if(killTimer)clearTimeout(killTimer);signal.removeEventListener('abort',abort);};
  p.stdout.on('data',(b:Buffer)=>{if(output.length<8192)output+=b.toString('utf8').slice(0,8192-output.length);});
  // Do not persist package-manager stderr: it can include local paths, proxy secrets and registry URLs.
  p.stderr.on('data',()=>{});
  p.on('error',()=>{if(done)return;clean();reject(error??Error('组件工具无法启动；可重试或使用快速整理'));});
  p.on('close',code=>{if(done)return;if(error)kill(true);clean();if(error)reject(error);else if(code!==0)reject(Error('组件工具执行失败；检查网络、代理和磁盘空间后重试，或使用快速整理'));else resolve(output);});
  signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();
 });
}
