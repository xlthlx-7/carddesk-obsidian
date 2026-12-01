import type {DiagnosticContext} from './diagnostics';
import {ProxySettings,validateProxyUrl} from './proxy-settings';
export type ProviderKind='openai'|'compatible'|'codex';
export interface ApiSettings extends ProxySettings {baseUrl:string;keyRef:string;visionModel:string;images:boolean;timeoutMs:number;maxOutputTokens:number;planningMaxOutputTokens?:number;}
export interface ProviderSettings {codexPath:string;model:string;connection?:ProviderKind;api?:ApiSettings;}
export interface ProviderIdentity {kind:ProviderKind;endpoint:string;model:string;}
export interface AgentUsage {inputTokens?:number;outputTokens?:number;}
export interface AgentMetadata extends ProviderIdentity {usage?:AgentUsage;}
export interface AgentRequest {purpose?:'discussion';outputTokens?:number;diagnostic?:DiagnosticContext;onTransport?:(status:number)=>void;executable?:string;model?:string;settings?:ProviderSettings;prompt:string;signal:AbortSignal;onText:(text:string)=>void;images?:string[];onMetadata?:(metadata:AgentMetadata)=>void;}
export interface AgentAdapter {run(request:AgentRequest):Promise<string>;}
export const defaultApiSettings=():ApiSettings=>({baseUrl:'https://api.openai.com/v1',keyRef:'',visionModel:'',images:false,timeoutMs:180000,maxOutputTokens:4096,planningMaxOutputTokens:8192,proxyMode:'system',proxyUrl:''});
export const providerKind=(s:ProviderSettings):ProviderKind=>s.connection??'codex';
export function apiBase(s:ProviderSettings):string {
 if(providerKind(s)==='openai')return 'https://api.openai.com/v1';
 let url:URL;try{url=new URL(s.api?.baseUrl??'');}catch{throw Error('请填写有效的 API Base URL');}
 if(url.username||url.password||url.search||url.hash)throw Error('API 地址不能包含密钥、账号、查询参数或锚点');
 const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
 if(url.protocol!=='https:'&&!(url.protocol==='http:'&&local))throw Error('API 地址须使用 HTTPS；仅本机回环地址允许 HTTP');
 if(/\/(chat\/completions|responses|models)\/?$/.test(url.pathname))throw Error('请填写 Base URL（例如 https://服务地址/v1），不要填写具体接口路径');
 return url.href.replace(/\/+$/,'');
}
export function validateProvider(s:ProviderSettings,ready=false){
 if(!['openai','compatible','codex'].includes(providerKind(s)))throw Error('AI 服务类型无效');
 if(s.api){const a=s.api;if(typeof a.baseUrl!=='string'||a.baseUrl.length>2000||typeof a.keyRef!=='string'||a.keyRef.length>120||a.keyRef!==''&&!/^[a-z0-9-]+$/.test(a.keyRef)||typeof a.visionModel!=='string'||a.visionModel.length>200||/[\x00-\x1f]/.test(a.visionModel)||typeof a.images!=='boolean'||!Number.isInteger(a.timeoutMs)||a.timeoutMs<10000||a.timeoutMs>600000||!Number.isInteger(a.maxOutputTokens)||a.maxOutputTokens<256||a.maxOutputTokens>32000||a.planningMaxOutputTokens!==undefined&&(!Number.isInteger(a.planningMaxOutputTokens)||a.planningMaxOutputTokens<256||a.planningMaxOutputTokens>32000)||Object.keys(a).some(k=>!['baseUrl','keyRef','visionModel','images','timeoutMs','maxOutputTokens','planningMaxOutputTokens','proxyMode','proxyUrl'].includes(k)))throw Error('API 配置无效；密钥只能保存为引用');}
 if(s.api){if(s.api.proxyMode!==undefined&&!['system','direct','custom'].includes(s.api.proxyMode))throw Error('代理模式无效');if(s.api.proxyUrl!==undefined&&(typeof s.api.proxyUrl!=='string'||s.api.proxyUrl.length>2000))throw Error('代理地址无效');if(s.api.proxyMode==='custom')validateProxyUrl(s.api.proxyUrl??'');}
 if(typeof s.model!=='string'||s.model.length>200||/[\x00-\x1f]/.test(s.model)||typeof s.codexPath!=='string')throw Error('模型配置无效');
 if(providerKind(s)!=='codex'){if(!s.api)throw Error('缺少 API 配置');if(ready){apiBase(s);if(!s.model.trim())throw Error('请在 AI 服务设置中填写模型名称');}}
 else if(ready&&!s.codexPath)throw Error('请在高级设置中配置 Codex 路径，或切换到 API 服务');
}
export function providerIdentity(s:ProviderSettings,vision=false):ProviderIdentity {validateProvider(s,true);return {kind:providerKind(s),endpoint:providerKind(s)==='codex'?'local-codex':apiBase(s),model:vision&&s.api?.visionModel?s.api.visionModel:s.model};}
export function sameProvider(a:ProviderIdentity,b:ProviderIdentity){return a.kind===b.kind&&a.endpoint===b.endpoint&&a.model===b.model;}
export function validateIdentity(v:ProviderIdentity,metadata=false){if(!v||Object.keys(v).some(k=>!(metadata?['kind','endpoint','model','usage']:['kind','endpoint','model']).includes(k))||!['openai','compatible','codex'].includes(v.kind)||typeof v.model!=='string'||v.model.length>200||typeof v.endpoint!=='string'||v.endpoint.length>2000)throw Error('AI 来源记录无效');if(v.kind==='codex'){if(v.endpoint!=='local-codex')throw Error('AI 来源无效');}else apiBase({connection:'compatible',codexPath:'',model:v.model,api:{...defaultApiSettings(),baseUrl:v.endpoint}});}
export function validateMetadata(v:AgentMetadata){validateIdentity(v,true);if(Object.keys(v).some(k=>!['kind','endpoint','model','usage'].includes(k)))throw Error('AI 来源包含未知字段');if(v.usage&&(Object.keys(v.usage).some(k=>!['inputTokens','outputTokens'].includes(k))||Object.values(v.usage).some(n=>!Number.isSafeInteger(n)||n<0)))throw Error('AI 用量记录无效');}
export function configuredRequest(settings:ProviderSettings,request:Omit<AgentRequest,'settings'|'executable'|'model'>):AgentRequest {const snapshot=JSON.parse(JSON.stringify(settings)) as ProviderSettings;validateProvider(snapshot,true);return {...request,settings:snapshot,executable:snapshot.codexPath,model:snapshot.model};}
export function validateImages(images?:string[]){if(images&&(images.length>8||images.some(i=>typeof i!=='string'||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(i)||i.length>12000000)||images.reduce((n,i)=>n+i.length,0)>20000000))throw Error('图片输入无效或过大，请缩小图片后重试');}

export function providerSummary(s:ProviderSettings):string {try{const i=providerIdentity(s);return (i.kind==='codex'?'本地 Codex':new URL(i.endpoint).host)+' · '+(i.model||'默认模型');}catch{return '未配置 AI 服务';}}
