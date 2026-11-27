import * as http from 'node:http';
import * as https from 'node:https';
export interface HttpInput {url:string;key:string;body?:unknown;signal:AbortSignal;timeoutMs:number;onChunk?:(text:string)=>void;}
export interface HttpOutput {status:number;contentType:string;text:string;}
export type ApiTransport=(input:HttpInput)=>Promise<HttpOutput>;
// Desktop Node transport supports SSE and real cancellation without renderer CORS.
export const apiTransport:ApiTransport=input=>new Promise((resolve,reject)=>{
 if(input.signal.aborted){reject(Error('已停止'));return;}let response:http.IncomingMessage|undefined;let finished=false,body='',bytes=0;
 const finish=(error?:Error)=>{if(finished)return;finished=true;clearTimeout(timer);input.signal.removeEventListener('abort',abort);response?.destroy();req.destroy();error?reject(error):resolve({status:response?.statusCode??0,contentType:String(response?.headers['content-type']??''),text:body});};
 const abort=()=>finish(Error('已停止'));
 const req=(input.url.startsWith('https:')?https:http).request(input.url,{method:input.body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+input.key,Accept:'text/event-stream, application/json',...(input.body===undefined?{}:{'Content-Type':'application/json'})}},res=>{
  response=res;const status=res.statusCode??0;if(status>=300&&status<400){finish(Error('API 返回重定向，已停止；请填写最终服务地址，密钥不会转发到其他地址'));return;}
  res.setEncoding('utf8');res.on('data',(chunk:string)=>{if(finished)return;try{bytes+=Buffer.byteLength(chunk);if(bytes>8000000)throw Error('API 响应过大，已停止');body+=chunk;if(status>=200&&status<300&&String(res.headers['content-type']).includes('text/event-stream'))input.onChunk?.(chunk);}catch(e){finish(e instanceof Error?e:Error('API 响应无效'));}});
  res.on('end',()=>finish());res.on('error',()=>finish(Error('API 连接中断；已保存进度保留，请手动重试')));res.on('aborted',()=>finish(Error('API 连接中断；请手动重试')));
 });
 const timer=setTimeout(()=>finish(Error('API 响应超时；已保存进度保留，请手动重试')),input.timeoutMs);
 req.on('error',()=>finish(input.signal.aborted?Error('已停止'):Error('无法连接 API；请检查地址、网络及证书')));input.signal.addEventListener('abort',abort,{once:true});
 if(input.signal.aborted){abort();return;}if(input.body!==undefined)req.write(JSON.stringify(input.body));req.end();
});
