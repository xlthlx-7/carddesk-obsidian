import type {CardTask} from './card-task-model';
import type {TaskRuntime} from './card-task-engine';
import {diagnosticCode,DiagnosticCode} from './diagnostics';
const issue:Partial<Record<DiagnosticCode,string>>={identity:'AI返回的编号或数量不符合要求',coverage:'AI返回的来源片段分配不符合要求',json:'AI返回格式不符合要求',validation:'AI返回结果未通过校验',plan_field:'AI返回的计划字段不完整',plan_empty:'AI返回了空主题',plan_budget:'AI规划的数量超过当前预算',network:'网络或代理连接失败',timeout:'服务回复超时',rate_limit:'服务暂时限流',service:'模型服务暂时异常',auth:'密钥不可用或服务权限不足，请先检查AI设置',quota:'账户额度不足，请先检查服务账户',provider:'AI服务配置需要检查或确认',storage:'本地保存失败，请先检查磁盘和目录权限',conflict:'文件发生变化，请先核对冲突',filtered:'服务未返回可用内容，请核对材料与服务规则',incomplete:'服务返回未完成结果，请先查看详情',truncated:'本段输出被截断，未当作完成保存',context:'当前请求超过容量限制，请先查看详情',stopped:'已停止，保存的进度保留'};
export function taskPresentation(t:CardTask,runtime:TaskRuntime|null=null,working=false,cancel=false,now=Date.now(),error=t.error){
 const s=runtime?.saved;let done=0,total=0,unit='',phase='准备任务';
 if(t.status==='complete'||t.status==='writing'){phase='保存文件';done=s?.written??t.written.length;total=s?.artifacts??t.artifacts.length;unit='个文件';}
 else if(t.book&&!t.book.originalChapters&&(s?.digests??t.book.digests.length)<t.book.chunks.length){phase='梳理材料';done=s?.digests??t.book.digests.length;total=t.book.chunks.length;unit='段材料';}
 else if(t.book&&!(s?.outline??t.book.outline.length)){phase='组织目录';total=1;unit='份目录';}
 else if(t.book&&(s?.planned??t.book.planned.length)<t.book.chunks.length){phase='规划卡片';done=s?.planned??t.book.planned.length;total=t.book.chunks.length;unit='段材料';}
 else if(!t.plan.length){phase='规划卡片';total=1;unit='份计划';}
 else if(!t.trial?.approval){phase=t.cards.length?'核对样卡':'确认拆法';done=s?.slots??t.trial?.slots.length??t.plan.reduce((n,p)=>n+p.count,0);total=done;unit='张计划';}
 else if(t.cards.length<(t.trial?.slots.length??0)){phase='生成卡片';done=s?.cards??t.cards.length;total=s?.slots??t.trial!.slots.length;unit='张卡片';}
 else if(t.trial?.relations==='pending'){phase='整理关联';done=s?.links??t.book?.linksDone.length??0;total=t.book?t.cards.filter(c=>c.mode!=='skip').length:1;unit=t.book?'张卡片':'组关联';}
 else{phase='核对保存';done=s?.cards??t.cards.length;total=t.cards.length;unit='张草稿';}
 if(runtime){switch(runtime.stage){
  case 'document-digest':phase='梳理材料';done=runtime.saved.digests;total=runtime.saved.chunks;unit='段材料';break;
  case 'document-outline':phase='组织目录';done=runtime.saved.outline?1:0;total=1;unit='份目录';break;
  case 'document-plan':phase='规划卡片';done=runtime.saved.planned;total=runtime.saved.chunks;unit='段材料';break;
  case 'task-generate':case 'task-sample':phase=t.trial&&!t.trial.approval?'试拆样卡':'生成卡片';done=runtime.saved.cards;total=t.trial&&!t.trial.approval?t.trial.sampleIds.length:runtime.saved.slots;unit='张卡片';break;
  case 'task-relations':phase='整理关联';done=runtime.saved.links;total=t.book?runtime.saved.active:1;unit=t.book?'张卡片':'组关联';break;
  case 'task-publish':phase='保存文件';done=runtime.saved.written;total=runtime.saved.artifacts;unit='个文件';break;
  case 'task-source':phase='核对材料';break;
 }}
 const failure=t.recovery?.failures[0],errorCode=error?diagnosticCode(error,'validation'):undefined,code=errorCode&&['auth','quota','provider','storage','conflict','stopped'].includes(errorCode)?errorCode:failure?.code??errorCode;
 let headline=phase==='确认拆法'?'拆法已准备好，请选择下一步':phase==='核对样卡'?'样卡已保存，请核对':phase==='核对保存'?'卡片草稿已就绪，等待确认保存':phase+'尚未完成';let detail='已保存的结果会保留，只处理未完成部分。',tone:'normal'|'working'|'warning'|'complete'='normal';
 if(t.status==='complete'){headline=error?'文件已保存，阅读尚未打开':'已保存到知识库';detail='打开阅读不会重新生成或重复写入。';tone='complete';}
 else if(working){tone='working';headline=cancel?'正在停止后续操作':'正在'+phase;detail=runtime?.retrying?'等待自动重试（'+runtime.retry+'/2）':runtime?.correcting?'AI结果未通过校验，正在补试（1/1）':runtime?.phase==='save'||runtime?.phase==='write'?'正在保存进度；当前写入完成后可停止。':runtime?.phase==='request'?'等待AI返回'+(now-runtime.lastActivityAt>=30000?'；较长时间没有新返回，可停止保留进度。':'。'):'正在处理，请稍候。';}
 else if(code||failure){tone='warning';headline=code==='stopped'?'已停止后续操作':phase==='规划卡片'?'规划未完成，等待处理':'这一步尚未完成';detail=issue[code??'unknown']??'本步骤未完成，请查看详情；已保存结果保留。';if(failure&&t.book){const n=t.book.chunks.findIndex(c=>failure.batch===c.id||failure.batch.startsWith(c.id+'-'));if(n>=0)detail='第'+(n+1)+'段材料：'+detail+'。';}}
 else if(t.book&&t.book.planned.length<t.book.chunks.length)headline='规划尚未完成，可以继续';
 const progress=phase==='规划卡片'&&t.book?'材料规划已完成 '+done+' / '+total+' 段；已保存 '+(s?.slots??t.trial?.slots.length??0)+' 张计划':total?'已保存 '+done+' / '+total+' '+unit:'';
 const elapsed=runtime?Math.max(0,Math.floor((now-runtime.startedAt)/1000)):0;
 return {headline,detail,tone,phase,done,total,progress,elapsed,code};
}
