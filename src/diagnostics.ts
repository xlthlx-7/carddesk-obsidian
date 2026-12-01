import type {App} from 'obsidian';
export type DiagnosticStage='agent'|'connection'|'models'|'chat'|'chat-card'|'material-import'|'material-extract'|'material-recognize'|'task-settings'|'task-plan'|'document-digest'|'document-outline'|'document-plan'|'task-sample'|'task-generate'|'task-relations'|'task-search'|'task-inspect'|'task-publish'|'task-source';
export type DiagnosticPhase='operation'|'request'|'validation'|'source'|'save'|'write';
export interface DiagnosticContext {outputTokenLimit?:number;stage:DiagnosticStage;phase?:DiagnosticPhase;taskId?:string;batch?:string;operationId?:string;saved?:number;total?:number;}
const stages:DiagnosticStage[]=['agent','connection','models','chat','chat-card','material-import','material-extract','material-recognize','task-settings','task-plan','document-digest','document-outline','document-plan','task-sample','task-generate','task-relations','task-search','task-inspect','task-publish','task-source'];
const phases:DiagnosticPhase[]=['operation','request','validation','source','save','write'];
const reasons={
 plan_field:['主题卡片字段缺失或类型错误','检查主题序号与fieldState；新版规划可补试一次，仍失败则记录待补做，不自动猜测或补造卡片。'],
 plan_empty:['主题没有规划任何卡片','该主题必须规划卡片，或将来源明确归入其他主题/取舍记录；不会自动丢弃空主题的来源。'],
 plan_budget:['卡片计划超过可用总量预算','按报告limit与actualCount核对任务/材料批次预算，调整规模或拆法后明确继续；不截断卡片列表。'],
 stopped:['用户停止或操作已取消','从最近任务核对已保存进度后手动继续；不会自动重发。'],
 auth:['密钥不可用或访问权限不足','在AI服务设置核对Key与模型权限，保存后测试连接；不要把Key写入报告。'],
 quota:['账户额度不足','检查服务商账户额度，处理后手动继续。'],
 rate_limit:['服务商限流','拆卡/识别请求退避重试最多两次；持续失败则暂缓本批，连续多批不可用时暂停。已有进度保留。'],
 timeout:['请求超时','拆卡/识别最多自动重试两次；持续失败暂缓本批或暂停。检查网络/服务状态，未落盘请求重试可能再次计费。'],
 network:['连接、代理或TLS异常','临时连接失败有限重试；持续失败请检查AI服务地址、代理和证书，不关闭TLS校验。'],
 filtered:['服务商内容过滤导致输出未完成','核对材料与服务商规则；不要通过增加输出预算或自动重试绕过过滤。'],
 incomplete:['API报告未完成，具体原因未识别','查看incompleteReason并核对服务状态；保留进度后手动处理，不自动重发。'],
 truncated:['模型输出截断或超过长度限制','新版正文批次可拆为单卡继续；单卡或规划仍截断则记待补做，核对输出预算。已有任务保留，不自动提额。'],
 context:['材料或请求超过上下文/容量限制','缩小材料范围、候选或卡片规模后重新确认；不自动截断原文。'],
 json:['返回结果不是预期JSON','新版拆卡/识别可补试一次；仍无效则暂缓本批并继续独立内容，之后核对协议或模型能力补做。'],
 conflict:['任务、来源或输出发生外部变化','停止操作并备份，核对原文件后重新打开任务；不要强行覆盖。'],
 storage:['本地文件读取或写入失败','检查目录权限、磁盘与同步状态；重新打开核对已落盘进度后继续。'],
 provider:['服务或模型配置不匹配','核对AI服务配置；换服务须在任务中明确确认。'],
 service:['模型服务返回异常','拆卡/识别最多退避重试两次；连续多个批次不可用时暂停，之后检查服务商状态再继续。'],
 review:['材料取舍尚未人工核对','可选核对并明确确认略过；新版任务也可不核对继续，将未核对片段重新纳入计划，不视为同意删除。'],
 coverage:['模型结果遗漏或错误分配来源片段','新版本批可补试一次或暂缓，继续其他独立内容；原文快照与已有卡片保留，覆盖校验不放宽。'],
 links:['模型返回未授权、重复或无效关联','新版关联可补试一次，仍失败记录待补做并暂缓；正文齐全可预览确认保存，不采用无效链接。'],
 identity:['模型返回的卡片或批次编号、数量不符','新版当前批次补试一次，仍失败暂缓并继续独立内容；不混入错误批次内容。'],
 validation:['模型结果未通过内容或结构校验','新版本步骤有限补试，仍失败则记录待补做；查看具体原因后补做，已保存内容保留。'],
 unknown:['未分类异常（原始错误不进入日志）','查看页面具体原因，导出报告并说明操作步骤；重新打开核对进度后再继续。']
} as const;
export type DiagnosticCode=keyof typeof reasons;
export interface PlanFailureDetails {themeIndex?:number;actualCount?:number;limit?:number;fieldState?:'missing'|'not-array'|'empty'|'invalid-count';valueType?:'null'|'object'|'string'|'number'|'boolean'|'undefined';}
/** These boundaries are authoritative; message matching must not turn them into local model errors. */
export class TaskPauseError extends Error {constructor(error:unknown,readonly diagnosticCode:'provider'|'context'='provider'){super(error instanceof Error?error.message:String(error));this.name='TaskPauseError';}}
export class TaskPersistenceError extends Error {constructor(error:unknown){super(error instanceof Error?error.message:String(error));this.name='TaskPersistenceError';}}
export class PlanValidationError extends Error {constructor(readonly diagnosticCode:'plan_field'|'plan_empty'|'plan_budget'|'coverage'|'identity',message:string,readonly details:PlanFailureDetails={}){super(message);this.name='PlanValidationError';}}
export type IncompleteReason='max_output_tokens'|'length'|'content_filter'|'max_messages'|'steered'|'unknown';
export interface FailureDetails extends PlanFailureDetails {incompleteReason?:IncompleteReason;outputTokenLimit?:number;}
export class IncompleteResponseError extends Error {
 readonly incompleteReason:IncompleteReason;
 constructor(reason:unknown,readonly outputTokenLimit:number){const safe:IncompleteReason=['max_output_tokens','length','content_filter','max_messages','steered'].includes(String(reason))?reason as IncompleteReason:'unknown';super(safe==='max_output_tokens'||safe==='length'?'API 输出预算已用尽（'+outputTokenLimit+' tokens）；本段未保存，可调整规划预算后继续':safe==='content_filter'?'API 内容过滤导致输出未完成；请核对材料与服务商规则':'API 报告输出未完成（原因：'+safe+'）；已保存进度保留，请核对后手动继续');this.name='IncompleteResponseError';this.incompleteReason=safe;}
}
export function diagnosticDetails(error:unknown):FailureDetails{return error instanceof PlanValidationError?error.details:error instanceof IncompleteResponseError?{incompleteReason:error.incompleteReason,outputTokenLimit:error.outputTokenLimit}:{};}
export interface DiagnosticEvent extends FailureDetails {id:string;at:string;operationId:string;stage:DiagnosticStage;phase:DiagnosticPhase;status:'complete'|'error'|'stopped';durationMs:number;taskId?:string;batch?:string;saved?:number;total?:number;provider?:'openai'|'compatible'|'codex';httpStatus?:number;code?:DiagnosticCode;reason?:string;recovery?:string;}
const uuid=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
export function diagnosticCode(error:unknown,phase:DiagnosticPhase='operation'):DiagnosticCode {
 if(error instanceof TaskPauseError)return error.diagnosticCode;
 if(error instanceof TaskPersistenceError)return 'storage';
 if(error instanceof IncompleteResponseError)return ['max_output_tokens','length'].includes(error.incompleteReason)?'truncated':error.incompleteReason==='content_filter'?'filtered':'incomplete';
 if(error instanceof PlanValidationError)return error.diagnosticCode;
 if(error instanceof SyntaxError)return 'json';
 const s=error instanceof Error?error.message:typeof error==='string'?error:'';
 if(/已停止|取消|aborted/i.test(s))return 'stopped';
 if(/API Key|密钥|API.*权限|HTTP 40[13]/i.test(s))return 'auth';
 if(/额度|quota/i.test(s))return 'quota';if(/API 请求受限|限流|HTTP 429/.test(s))return 'rate_limit';
 if(/超时|timeout|ETIMEDOUT/i.test(s))return 'timeout';
 if(/截断|未完整|提前结束|输出未完成|回复超过/.test(s))return 'truncated';
 if(/连接|网络|代理|证书|TLS|DNS/.test(s))return 'network';
 if(/上下文|超过.*字符|超过.*片段|超过.*批次|超过.*上限/.test(s))return 'context';
 if(/待核对的略过/.test(s))return 'review';
 if(/略过片段/.test(s))return 'coverage';
 if(/遗漏|覆盖.*来源|来源.*覆盖|来源编号|分配.*片段/.test(s))return 'coverage';if(/关联.*无效|关联.*重复|关联目标|未授权.*目标|阅读入口|内链/.test(s))return 'links';if(/编号|数量|身份/.test(s)&&phase==='validation')return 'identity';
 if(/JSON|json/.test(s))return 'json';
 if(/变化|丢失|冲突|已存在|已移|外部修改|不同内容/.test(s))return 'conflict';
 if(/保存|写入|读取|文件|目录|ENOSPC|EACCES|ENOENT|磁盘/.test(s)||phase==='save'||phase==='write')return 'storage';
 if(/配置|服务.*改变|模型不存在|模型.*填写/.test(s))return 'provider';
 if(/API.*错误|服务.*异常|HTTP 5/.test(s))return 'service';
 return phase==='validation'?'validation':'unknown';
}
function safeEvent(input:Partial<DiagnosticEvent>):DiagnosticEvent {
 const e:DiagnosticEvent={id:uuid(input.id)?input.id:crypto.randomUUID(),at:typeof input.at==='string'&&/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(input.at)?input.at:new Date().toISOString(),operationId:uuid(input.operationId)?input.operationId:crypto.randomUUID(),stage:stages.includes(input.stage!)?input.stage!:'agent',phase:phases.includes(input.phase!)?input.phase!:'operation',status:['complete','error','stopped'].includes(input.status!)?input.status!:'error',durationMs:Number.isSafeInteger(input.durationMs)&&input.durationMs!>=0?Math.min(input.durationMs!,86400000):0};
 if(uuid(input.taskId))e.taskId=input.taskId;
 if(typeof input.batch==='string'&&/^(?:b[1-9]\d*(?:-p[1-9]\d*-s[1-9]\d*)?|p[1-9]\d*(?:-c[1-9]\d*)?|page-[1-9]\d*|file-[1-9]\d*|group-[1-9]\d*)(?:,(?:p[1-9]\d*-c[1-9]\d*)){0,9}$/.test(input.batch)&&input.batch.length<=150)e.batch=input.batch;
 if(['max_output_tokens','length','content_filter','max_messages','steered','unknown'].includes(input.incompleteReason!))e.incompleteReason=input.incompleteReason;
 if(Number.isInteger(input.outputTokenLimit)&&input.outputTokenLimit!>=256&&input.outputTokenLimit!<=32000)e.outputTokenLimit=input.outputTokenLimit;
 for(const k of ['themeIndex','actualCount','limit'] as const)if(Number.isSafeInteger(input[k])&&input[k]!>=0&&input[k]!<=1000000)e[k]=input[k];
 if(['missing','not-array','empty','invalid-count'].includes(input.fieldState!))e.fieldState=input.fieldState;
 if(['null','object','string','number','boolean','undefined'].includes(input.valueType!))e.valueType=input.valueType;
 for(const k of ['saved','total'] as const)if(Number.isSafeInteger(input[k])&&input[k]!>=0&&input[k]!<=100000)e[k]=input[k];
 if(['openai','compatible','codex'].includes(input.provider!))e.provider=input.provider;
 if(Number.isInteger(input.httpStatus)&&input.httpStatus!>=100&&input.httpStatus!<=599)e.httpStatus=input.httpStatus;
 if(input.code&&Object.prototype.hasOwnProperty.call(reasons,input.code)){e.code=input.code;[e.reason,e.recovery]=reasons[input.code];}return e;
}
/** Strict projection: raw errors, prompts, paths, endpoints, models and headers never enter the journal. */
export class Diagnostics {
 private events:DiagnosticEvent[]=[];private queue=Promise.resolve();private blocked=false;private failed=false;
 constructor(private io:{read:()=>Promise<string|null>;write:(text:string)=>Promise<void>},private warning:()=>void=()=>{}){}
 private warn(){try{this.warning();}catch{}}
 async load(){try{const text=await this.io.read();if(text!==null){if(text.length>1000000)throw Error();const v=JSON.parse(text);if(v.schemaVersion!==1||!Array.isArray(v.events)||v.events.length>500)throw Error();this.events=v.events.map((e:any)=>safeEvent(e??{}));}}catch{this.blocked=true;this.failed=true;this.warn();}}
 async record(input:Partial<DiagnosticEvent>){const e=safeEvent(input);const next=this.queue.then(async()=>{this.events.push(e);this.events=this.events.slice(-500);if(this.blocked)return;try{await this.io.write(JSON.stringify({schemaVersion:1,events:this.events}));}catch{if(!this.failed)this.warn();this.failed=true;}});this.queue=next.catch(()=>{});await next.catch(()=>{});}
 async run<T>(context:DiagnosticContext,work:()=>Promise<T>,transport?:{provider?:'openai'|'compatible'|'codex';httpStatus?:number}):Promise<T>{const started=Date.now(),operationId=context.operationId??crypto.randomUUID();try{const result=await work();await this.record({...context,...transport,operationId,status:'complete',durationMs:Date.now()-started});return result;}catch(error){const code=diagnosticCode(error,context.phase);await this.record({...context,...transport,operationId,status:code==='stopped'?'stopped':'error',durationMs:Date.now()-started,code,...diagnosticDetails(error)});throw error;}}
 async report(){await this.queue;return {schemaVersion:1,generatedAt:new Date().toISOString(),pluginVersion:'0.5.0',scope:'current-vault-last-500-events',storage:this.blocked?'unreadable-existing-journal':this.failed?'write-failed-memory-included':'ok',privacy:'No keys, source text, prompts, chat bodies, raw errors, file names, URLs or response bodies.',readingGuide:'request/complete仅指模型请求返回；validation/error表示返回后的校验失败。save/write为本地保存与写入。saved/total为该阶段进度；batch为内部批次/卡片/页码/文件序号。最近500条可能包含同一operationId的请求与上层失败，不代表多次计费。',events:this.events.map(safeEvent)};}
}
const journals=new WeakMap<App,Diagnostics>();
export const diagnostics=(app:App)=>journals.get(app);
export async function installDiagnostics(app:App,path:string,warning:()=>void){const a=app.vault.adapter;const log=new Diagnostics({read:async()=>await a.exists(path)?a.read(path):null,write:text=>a.write(path,text)},warning);journals.set(app,log);await log.load();return log;}
export async function exportDiagnostics(app:App){const log=diagnostics(app);if(!log)throw Error('诊断尚未初始化');const directory='Carddesk/diagnostics';for(const path of ['Carddesk',directory]){if(!await app.vault.adapter.exists(path))await app.vault.createFolder(path);}const path=directory+'/report-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomUUID()+'.json';await app.vault.create(path,JSON.stringify(await log.report(),null,2)+'\n');return path;}
