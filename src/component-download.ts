import {request} from 'node:https';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {unzipSync} from 'fflate';
import {HttpsProxyAgent} from 'https-proxy-agent';
import {resolveProxy,ProxySettings} from './api-proxy';
export const UV_VERSION='0.12.5';
const targets:Record<string,[string,string]>={
 'darwin-arm64':['aarch64-apple-darwin.tar.gz','5bb0e5fe008a773c3dbcb97ff79cd89e1241464fe9d2f986d52ad8f1b037bd62'],
 'darwin-x64':['x86_64-apple-darwin.tar.gz','b3b2137477cf96c9686ebfb71524614cec780c673fd73e59bce099aef02e70e8'],
 'win32-x64':['x86_64-pc-windows-msvc.zip','4c4d49d8738847d9b71ba319e49a5688c93eac0fe6204b1df24e98528dddf39a'],
 'win32-arm64':['aarch64-pc-windows-msvc.zip','724279317fee6e5fa8ad1908e4eba2bbe764ef1ece5b3f4597927b62b1fe562a'],
 'linux-x64':['x86_64-unknown-linux-gnu.tar.gz','68a509da24b06b4223a1c0175fb5eb5bc79342b76cbeff0cfe51ac3f5b17b6b2'],
 'linux-arm64':['aarch64-unknown-linux-gnu.tar.gz','9bf43b4d1a07665bf64d4c4e710930b382321a785e0eb10aac07f46471f86a31']
};
export function bootstrapTarget(platform=process.platform,arch=process.arch){const target=targets[platform+'-'+arch];if(!target)throw Error('当前平台暂不支持自动准备，可使用快速整理或高级本地环境');return {file:'uv-'+target[0],sha256:target[1],windows:platform==='win32'};}
export function verifyArchive(data:Buffer,expected:string){if(createHash('sha256').update(data).digest('hex')!==expected)throw Error('组件下载校验失败，未执行；请重新下载');}
export function unpackUv(data:Buffer,windows:boolean):Buffer {
 if(windows){const files=unzipSync(data,{filter:f=>f.name==='uv.exe'&&f.originalSize<=80000000});if(!files['uv.exe']||files['uv.exe'].length>80000000)throw Error('组件压缩包缺少有效工具');return Buffer.from(files['uv.exe']);}
 const tar=gunzipSync(data,{maxOutputLength:100000000});
 for(let offset=0;offset+512<=tar.length;){const header=tar.subarray(offset,offset+512),name=header.subarray(0,100).toString().replace(/\0.*$/s,''),sizeText=header.subarray(124,136).toString().replace(/\0.*$/s,'').trim();if(!name)break;if(!/^[0-7]+$/.test(sizeText))throw Error('组件压缩包无效');const size=parseInt(sizeText,8),type=header[156];if(size<0||offset+512+size>tar.length)throw Error('组件压缩包不完整');if(/^uv-[a-zA-Z0-9_-]+\/uv$/.test(name)&&(type===0||type===48)&&size<=80000000)return tar.subarray(offset+512,offset+512+size);offset+=512+Math.ceil(size/512)*512;}
 throw Error('组件压缩包缺少有效工具');
}
/** Public bootstrap only. No Authorization header, no API key and no material payload. */
export async function downloadComponent(url:string,signal:AbortSignal,proxy:ProxySettings={},depth=0):Promise<Buffer>{
 const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||(u.port&&u.port!=='443')||!(u.hostname==='github.com'||u.hostname.endsWith('.githubusercontent.com'))||depth>5)throw Error('组件下载地址或重定向不受支持');
 if(signal.aborted)throw Error('已停止组件下载');const route=await resolveProxy(url,proxy);if(signal.aborted)throw Error('已停止组件下载');
 const result=await new Promise<Buffer|string>((resolve,reject)=>{
  const agent=route?new HttpsProxyAgent(route):undefined;let res:import('node:http').IncomingMessage|undefined,finished=false;const parts:Buffer[]=[];let size=0;
  const finish=(error?:Error,value?:Buffer|string)=>{if(finished)return;finished=true;clearTimeout(timer);signal.removeEventListener('abort',abort);res?.destroy();req.destroy();agent?.destroy();error?reject(error):resolve(value!);};
  const abort=()=>finish(Error('已停止组件下载；可手动重试'));
  const req=request(u,{agent,headers:{'User-Agent':'Carddesk-components','Accept':'application/octet-stream'}},r=>{res=r;const status=r.statusCode??0;if([301,302,303,307,308].includes(status)){finish(undefined,new URL(r.headers.location??'',u).href);return;}if(status!==200){finish(Error('组件下载失败（HTTP '+status+'），可重试或快速整理'));return;}r.on('data',(b:Buffer)=>{size+=b.length;if(size>64000000){finish(Error('组件下载超过64MB上限'));return;}parts.push(b);});r.on('end',()=>finish(undefined,Buffer.concat(parts)));r.on('error',()=>finish(Error('组件下载中断，请检查网络与代理后重试')));r.on('aborted',()=>finish(Error('组件下载中断，可重试')));});
  const timer=setTimeout(()=>finish(Error('组件下载超时，请检查网络与代理后重试')),180000);req.on('error',()=>finish(Error('无法下载组件，请检查网络、代理与证书后重试')));signal.addEventListener('abort',abort,{once:true});if(signal.aborted){abort();return;}req.end();
 });return typeof result==='string'?downloadComponent(result,signal,proxy,depth+1):result;
}
