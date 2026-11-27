import {execFile} from 'node:child_process';
import {ProxySettings,proxyFor,bypassProxy} from './proxy-settings';
export {ProxySettings,proxyFor,bypassProxy,validateProxyUrl} from './proxy-settings';
let cache:{until:number;value:Promise<string>}|undefined;
function macProxy():Promise<string>{if(cache&&cache.until>Date.now())return cache.value;const value=new Promise<string>((resolve,reject)=>{execFile('/usr/sbin/scutil',['--proxy'],{timeout:2000,maxBuffer:65536},(error,stdout)=>error?reject(Error('无法读取系统代理，请在 AI 高级设置中选择手动代理或直连')):resolve(stdout));});cache={until:Date.now()+5000,value};return value;}
export async function resolveProxy(url:string,settings:ProxySettings={}):Promise<string>{
 const preliminary=proxyFor(url,settings);if(preliminary||(settings.proxyMode??'system')!=='system'||process.platform!=='darwin'||bypassProxy(url,process.env.no_proxy??process.env.NO_PROXY??'')||['localhost','[::1]'].includes(new URL(url).hostname)||new URL(url).hostname.startsWith('127.'))return preliminary;
 return proxyFor(url,settings,process.env,await macProxy());
}
