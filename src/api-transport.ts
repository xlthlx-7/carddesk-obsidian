import {HttpsProxyAgent} from 'https-proxy-agent';
import {HttpProxyAgent} from 'http-proxy-agent';
import {ProxySettings,resolveProxy} from './api-proxy';
import * as http from 'node:http';
import * as https from 'node:https';
export interface HttpInput {url:string;key:string;body?:unknown;signal:AbortSignal;timeoutMs:number;proxy?:ProxySettings;onChunk?:(text:string)=>void;onResponse?:(status:number)=>void;}
export interface HttpOutput {status:number;contentType:string;text:string;}
export type ApiTransport=(input:HttpInput)=>Promise<HttpOutput>;
// Keep Node SSE/cancellation, with an explicit system/custom proxy instead of silent direct-only traffic.
export function networkError(error:unknown,proxied=false):Error {const code=(error as NodeJS.ErrnoException)?.code;const route=proxied?'代理连接':'直连';const detail=code==='ENOTFOUND'||code==='EAI_AGAIN'?'DNS解析失败':code==='ECONNREFUSED'?'连接被拒绝，请检查代理程序或地址端口':code==='ECONNRESET'?'连接被重置，请检查代理与网络线路':code==='ETIMEDOUT'||code==='ESOCKETTIMEDOUT'?'网络连接超时':code&&/CERT|TLS|SSL|VERIFY/.test(code)?'证书或TLS校验失败；请检查系统时间和证书，不要关闭校验':'网络请求失败，请检查代理、地址与证书';return Error('无法连接 API（'+route+'）：'+detail+(code&&/^[A-Z0-9_]{1,60}$/.test(code)?' ['+code+']':''));}
export const apiTransport:ApiTransport=async input=>{if(input.signal.aborted)throw Error('已停止');const proxy=await resolveProxy(input.url,input.proxy);return new Promise((resolve,reject)=>{
 if(input.signal.aborted){reject(Error('已停止'));return;}let response:http.IncomingMessage|undefined;let finished=false,body='',bytes=0;const connection=new AbortController();const agent=proxy?(input.url.startsWith('https:')?new HttpsProxyAgent(proxy,{signal:connection.signal}):new HttpProxyAgent(proxy,{signal:connection.signal})):undefined;
 const finish=(error?:Error)=>{if(finished)return;finished=true;clearTimeout(timer);input.signal.removeEventListener('abort',abort);response?.destroy();req.destroy();connection.abort();agent?.destroy();error?reject(error):resolve({status:response?.statusCode??0,contentType:String(response?.headers['content-type']??''),text:body});};
 const abort=()=>finish(Error('已停止'));
 const req=(input.url.startsWith('https:')?https:http).request(input.url,{agent,method:input.body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+input.key,Accept:'text/event-stream, application/json',...(input.body===undefined?{}:{'Content-Type':'application/json'})}},res=>{
  response=res;input.onResponse?.(res.statusCode??0);const status=res.statusCode??0;if(status>=300&&status<400){finish(Error('API 返回重定向，已停止；请填写最终服务地址，密钥不会转发到其他地址'));return;}
  res.setEncoding('utf8');res.on('data',(chunk:string)=>{if(finished)return;try{bytes+=Buffer.byteLength(chunk);if(bytes>8000000)throw Error('API 响应过大，已停止');body+=chunk;if(status>=200&&status<300&&String(res.headers['content-type']).includes('text/event-stream'))input.onChunk?.(chunk);}catch(e){finish(e instanceof Error?e:Error('API 响应无效'));}});
  res.on('end',()=>finish());res.on('error',()=>finish(Error('API 连接中断；已保存进度保留，请手动重试')));res.on('aborted',()=>finish(Error('API 连接中断；请手动重试')));
 });
 const timer=setTimeout(()=>finish(Error('API 响应超时；已保存进度保留，请手动重试')),input.timeoutMs);
 req.on('error',error=>finish(input.signal.aborted?Error('已停止'):networkError(error,!!proxy)));input.signal.addEventListener('abort',abort,{once:true});
 if(input.signal.aborted){abort();return;}if(input.body!==undefined)req.write(JSON.stringify(input.body));req.end();
});};
