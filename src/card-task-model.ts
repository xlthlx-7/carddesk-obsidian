import {TaskRecovery} from './task-recovery';
import {PlanValidationError} from './diagnostics';
import {AgentMetadata,ProviderIdentity,validateIdentity,validateMetadata} from './agent-provider';
import {binaryHash} from './material-hash';
import {TaskPreferences,ExcludedUnit,QuoteRange,defaultPreferences,validatePreferences,validateQuotes,taskCardBody} from './task-options';
import {MaterialProvenance,validateProvenance} from './material-types';
import {safePath, Manifest, CardInfo} from './protocol-validator';
export interface SourceUnit {id:number;startLine:number;endLine:number;text:string;}
export interface TaskSection {chapterId?:string;id:string;title:string;question:string;unitIds:number[];count:number;}
export interface TaskLink {targetId:string;text:string;reason:string;approved:boolean;}
export interface TaskCard {quotes?:QuoteRange[];id:string;sectionId:string;title:string;body:string;unitIds:number[];links:TaskLink[];mode:'create'|'skip'|'reuse';reusePath?:string;}
export interface TaskCandidate {cardId:string;path:string;body:string;score:number;selected:boolean;kind?:'extends'|'prerequisite'|'example'|'duplicate'|'none';reason?:string;linkText?:string;approved?:boolean;}
export interface TaskArtifact {path:string;text:string;}
export interface TaskSlot {id:string;sectionId:string;title:string;question:string;unitIds:number[];kind:'concept'|'example'|'reasoning'|'boundary'|'overview';}
export interface TrialStandard {route:'sample'|'direct';signature:string;examples:TaskCard[];}
export interface DocumentChunk {id:string;unitIds:number[];}
export interface DocumentDigest {chunkId:string;summary:string;}
export interface DocumentChapter {id:string;title:string;question:string;chunkIds:string[];}
export interface DocumentPlanning {chunkId:string;sections:TaskSection[];excludedUnits:ExcludedUnit[];slots:TaskSlot[];}
export interface OriginalTaskChapter {id:string;title:string;unitIds:number[];}
export interface DocumentWorkflow {originalChapters?:OriginalTaskChapter[];planning?:DocumentPlanning;parked?:DocumentPlanning[];chunks:DocumentChunk[];digests:DocumentDigest[];outline:DocumentChapter[];planned:string[];linksDone:string[];maxCards:number;}
export interface TrialRevision {recovery?:TaskRecovery;book?:DocumentWorkflow;preferences:TaskPreferences;focus:string;plan:TaskSection[];excludedUnits?:ExcludedUnit[];cards:TaskCard[];generated:string[];trial:Omit<TrialWorkflow,'previous'|'approval'>;}
export interface TrialWorkflow {revision:number;slots:TaskSlot[];sampleIds:string[];feedback:string;style:'normal'|'concise';relations:'pending'|'suggested'|'skipped';approval?:TrialStandard;previous?:TrialRevision;}
export interface TaskInference {at:string;provider:AgentMetadata;status:'pending'|'complete'|'error';}
export interface TaskAI {approved:ProviderIdentity;history:TaskInference[];}
export interface CardTask {recovery?:TaskRecovery;book?:DocumentWorkflow;ai?:TaskAI;trial?:TrialWorkflow;preferences?:TaskPreferences;excludedUnits?:ExcludedUnit[];schemaVersion:1|2|3;preparingSource?:true;id:string;title:string;focus:string;cardsRoot:string;searchRoot:string;source:{path:string;originalPath:string;text:string;import?:MaterialProvenance;};plan:TaskSection[];generated:string[];cards:TaskCard[];candidates:TaskCandidate[];searchWarnings:string[];artifacts:TaskArtifact[];written:string[];status:'draft'|'writing'|'complete';updatedAt:string;error:string;}
const idPattern=/^[a-zA-Z0-9-]{1,80}$/;
export function taskJson(text:string):any {return JSON.parse(text.trim().replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,''));}
export function bounded(value:unknown,label:string,max:number,empty=false):asserts value is string {
 if(typeof value!=='string'||(!empty&&!value.trim())||value.length>max)throw Error(label+'无效或超过 '+max+' 字符');
}
export function plainLabel(value:unknown,label:string,max=120):asserts value is string {bounded(value,label,max);if(/[\[\]|\r\n\x00-\x1f]/.test(value))throw Error(label+'不能包含换行、内链或控制符');}
export function sourceUnits(text:string,document=false):SourceUnit[]{
 bounded(text,'原文',document?1000000:30000);const lines=text.split('\n'),units:SourceUnit[]=[];let start=0,buffer='';
 const flush=(end:number)=>{if(buffer.trim()){units.push({id:units.length+1,startLine:start+1,endLine:end,text:buffer});}buffer='';start=end;};
 for(let i=0;i<lines.length;i++){
  if(lines[i].length>5000)throw Error('原文单行超过 5000 字符，请先按段落换行');
  if(buffer.length+lines[i].length>5000)flush(i);
  buffer+=lines[i]+(i<lines.length-1?'\n':'');
  if(!lines[i].trim()&&buffer.trim())flush(i+1);
 }
 flush(lines.length);if(!units.length||units.length>(document?4000:60))throw Error(document?'整份材料最多4000个有效片段，请减少范围或合并过碎段落':'原文需为 1～60 个有效片段，请合并过碎段落或分篇处理');return units;
}
const unitCache=new WeakMap<object,{text:string;document:boolean;units:SourceUnit[]}>();
export function taskSourceUnits(t:Pick<CardTask,'schemaVersion'|'source'>){const document=t.schemaVersion===3,cached=unitCache.get(t.source);if(cached&&cached.text===t.source.text&&cached.document===document)return cached.units;const units=sourceUnits(t.source.text,document);unitCache.set(t.source,{text:t.source.text,document,units});return units;}
function unitIds(value:unknown,allowed:Set<number>):asserts value is number[]{if(!Array.isArray(value)||!value.length||new Set(value).size!==value.length||value.some(v=>!Number.isInteger(v)||!allowed.has(v)))throw new PlanValidationError('coverage','来源片段编号无效或重复；只能使用本次units中提供的id，不能使用页码或自行连续编号',{actualCount:Array.isArray(value)?value.length:0,limit:allowed.size});}
export function parseTaskPlan(text:string,units:SourceUnit[],document=false):TaskSection[]{
 const raw=taskJson(text);if(!Array.isArray(raw.sections)||!raw.sections.length||raw.sections.length>(document?100:10))throw Error(document?'结构需包含1～100个主题':'结构需包含 1～10 个主题');
 const allowed=new Set(units.map(u=>u.id)),seen=new Set<number>();let total=0;
 const plan=raw.sections.map((s:any,i:number)=>{plainLabel(s.title,'主题标题');plainLabel(s.question,'核心问题',500);unitIds(s.unitIds,allowed);if(!Number.isInteger(s.count)||s.count<1)throw new PlanValidationError('plan_field','第'+(i+1)+'个主题的卡数必须为正整数',{themeIndex:i+1,fieldState:'invalid-count'});if(s.count>(document?300:30))throw new PlanValidationError('plan_budget','第'+(i+1)+'个主题卡数超过任务总量上限',{themeIndex:i+1,actualCount:s.count,limit:document?300:30});total+=s.count;for(const id of s.unitIds){if(seen.has(id))throw Error('结构重复分配原文片段 '+id);seen.add(id);}return {id:'p'+(i+1),title:s.title,question:s.question,unitIds:s.unitIds,count:s.count};});
 if(total>(document?300:30))throw new PlanValidationError('plan_budget','结构合计'+total+'张卡，超过任务总量上限'+(document?300:30),{actualCount:total,limit:document?300:30});if(seen.size!==allowed.size)throw Error('结构必须覆盖全部已纳入的原文片段');return plan;
}
export const taskPreferences=(t:Pick<CardTask,'preferences'>)=>t.preferences?validatePreferences(t.preferences):defaultPreferences();
export function pageNumberOnly(text:string){const label=/^【PDF 第(\d+)页；(?:本地提取|模型识别，待核对)】\s*/.exec(text),clean=text.replace(/^【PDF 第\d+页；(?:本地提取|模型识别，待核对)】\s*/, '').trim();if(/^\d{1,5}$/.test(clean))return !!label&&Number(label[1])===Number(clean);return /^(?:第\s*\d{1,5}\s*页(?:\s*[\/／]\s*(?:共\s*)?\d{1,5}\s*页?)?|page\s*\d{1,5}(?:\s*of\s*\d{1,5})?)$/i.test(clean);}
export function pendingExclusions(t:Pick<CardTask,'preferences'|'excludedUnits'>){return taskPreferences(t).scope==='all'?(t.excludedUnits??[]).filter(x=>!x.approved):[];}
export function requireExclusionReview(t:CardTask){if(pendingExclusions(t).length)throw Error('有待核对的略过片段；请先查看原文与理由，明确确认或重新规划');}
export function parseTaskStructure(text:string,units:SourceUnit[],preferences:TaskPreferences,document=false,persisted=false):{plan:TaskSection[];excludedUnits:ExcludedUnit[]}{
 const raw=taskJson(text),excluded=raw.excludedUnits??[];
 if(!Array.isArray(excluded))throw Error('略过片段列表格式错误：excludedUnits必须为数组');if(excluded.length>units.length)throw Error('略过片段数量超过本批来源数量');
 const ids=new Set<number>();const excludedUnits:ExcludedUnit[]=excluded.map((x:ExcludedUnit)=>{if(!x||!Number.isInteger(x.unitId)||!units.some(u=>u.id===x.unitId)||ids.has(x.unitId))throw Error('略过片段编号无效或重复');ids.add(x.unitId);bounded(x.reason,'略过理由',500);if(x.kind!==undefined&&!['noise','content','uncertain','outline-detail'].includes(x.kind))throw Error('略过片段分类无效');if(x.approved!==undefined&&typeof x.approved!=='boolean')throw Error('略过核对状态无效');if(preferences.scope==='all')return {unitId:x.unitId,reason:x.reason,kind:pageNumberOnly(units.find(u=>u.id===x.unitId)!.text)?'noise':x.kind??'uncertain',approved:pageNumberOnly(units.find(u=>u.id===x.unitId)!.text)||(persisted&&x.approved===true)};return {unitId:x.unitId,reason:x.reason,...(x.kind?{kind:x.kind}:{}),...(persisted&&x.approved!==undefined?{approved:x.approved}:{})};});
 const included=units.filter(u=>!ids.has(u.id));if(!included.length){if(!Array.isArray(raw.sections)||raw.sections.length)throw Error('全批略过时主题必须为空');return {plan:[],excludedUnits};}
 const plan=parseTaskPlan(JSON.stringify({sections:raw.sections}),included,document);
 if(preferences.mode==='outline'&&plan.some(p=>p.count!==1))throw Error('大纲模式每主题只能有1张纲要卡');
 return {plan,excludedUnits};
}
export function parseTaskBatch(text:string,section:TaskSection,prior:TaskCard[],options?:{preferences:TaskPreferences;source:string;document?:boolean}):TaskCard[]{
 const raw=taskJson(text);if(!Array.isArray(raw.cards)||raw.cards.length!==section.count)throw Error('返回卡片数应为 '+section.count+'，请重试该批');
 const ids=new Set([...prior.map(c=>c.id),...raw.cards.map((_:unknown,i:number)=>section.id+'-c'+(i+1))]);
 const cards:TaskCard[]=raw.cards.map((c:any,i:number)=>{plainLabel(c.title,'卡片标题');bounded(c.body,'卡片正文',options?.preferences.mode==='outline'?1000:4000,options?.preferences.mode==='excerpt');if(/\[\[|!?\[[^\]]*\]\s*\(|^\s{0,3}\[[^\]]+\]:/m.test(c.body))throw Error('正文链接须通过结构化 links 提供，不接受猜测路径');unitIds(c.unitIds,new Set(section.unitIds));if(!Array.isArray(c.links)||c.links.length>8)throw Error('每卡最多 8 条关联');
  const id=section.id+'-c'+(i+1),targets=new Set<string>();const links=c.links.map((l:any)=>{if(!ids.has(l.targetId)||l.targetId===id||targets.has(l.targetId))throw Error('关联卡片编号无效或重复');targets.add(l.targetId);plainLabel(l.text,'链接文字');bounded(l.reason,'关联理由',500);return {targetId:l.targetId,text:l.text,reason:l.reason,approved:true};});
  const card:TaskCard={id,sectionId:section.id,title:c.title,body:c.body,unitIds:c.unitIds,links,mode:'create'};
  if(options?.preferences.mode==='excerpt'){card.quotes=validateQuotes(c.quotes,c.unitIds,sourceUnits(options.source,options.document),options.source);bounded(taskCardBody(options.source,card),'摘录与说明',4000);}else if(c.quotes!==undefined)throw Error('仅原文摘录模式接受quotes');return card;
 });
 const covered=new Set(cards.flatMap(c=>c.unitIds));if(section.unitIds.some(id=>!covered.has(id)))throw Error('本批遗漏原文片段，未保存该批，请重试');return cards;
}
export function taskEntryPath(task:CardTask){return task.cardsRoot+'/'+task.id+'/入口.md';}
export function taskCardPath(task:CardTask,card:TaskCard){return card.mode==='reuse'?card.reusePath!:task.cardsRoot+'/'+task.id+'/'+card.id+'.md';}
export function validateTask(raw:unknown):CardTask {
 const t=raw as CardTask;
 if(t?.recovery){const r=t.recovery;if(!Array.isArray(r.failures)||r.failures.length>600||!Array.isArray(r.retainedUnitIds)||r.retainedUnitIds.length>4000||new Set(r.retainedUnitIds).size!==r.retainedUnitIds.length||r.retainedUnitIds.some(id=>!Number.isInteger(id)||!taskSourceUnits(t).some(u=>u.id===id)))throw Error('任务恢复记录无效');const keys=new Set<string>();for(const f of r.failures){const key=f.stage+':'+f.batch;if(!['document-digest','document-outline','document-plan','task-plan','task-generate','task-relations'].includes(f.stage)||typeof f.batch!=='string'||!/^[a-zA-Z0-9,-]{1,200}$/.test(f.batch)||!['rate_limit','timeout','network','service','json','validation','identity','coverage','links','truncated','context','plan_field','plan_empty','plan_budget','filtered','incomplete'].includes(f.code)||keys.has(key))throw Error('失败批次记录无效');keys.add(key);}}
if(t?.ai){validateIdentity(t.ai.approved);if(!Array.isArray(t.ai.history)||t.ai.history.length>(t.schemaVersion===3?1200:300))throw Error('AI 调用记录无效或过多');for(const r of t.ai.history){if(!r||typeof r.at!=='string'||r.at.length>100||!['pending','complete','error'].includes(r.status))throw Error('AI 调用状态无效');validateMetadata(r.provider);}}
if(!t||![1,2,3].includes(t.schemaVersion)||typeof t.id!=='string'||!idPattern.test(t.id)||!safePath(t.cardsRoot)||!(t.searchRoot===''||safePath(t.searchRoot)))throw Error('拆卡任务格式或目录无效');
 plainLabel(t.title,'任务标题');bounded(t.focus,'整理重点',1000,true);if(!t.source||t.source.path!=='Sources/Carddesk/'+t.id+'.md')throw Error('任务来源快照路径无效');bounded(t.source.originalPath,'原文件路径',1000,true);const units=taskSourceUnits(t),preferences=taskPreferences(t);if(preferences.scope==='focus')bounded(t.focus,'指定问题',1000);if(t.source.import)validateProvenance(t.source.import,t.source.text,t.schemaVersion===3);
 if(!Array.isArray(t.plan)||!Array.isArray(t.generated)||!Array.isArray(t.cards)||!Array.isArray(t.candidates)||!Array.isArray(t.artifacts)||!Array.isArray(t.written)||!Array.isArray(t.searchWarnings)||t.cards.length>(t.schemaVersion===3?300:30)||t.candidates.length>(t.schemaVersion===3?900:90)||t.artifacts.length>(t.schemaVersion===3?352:32))throw Error('拆卡任务内容或上限无效');
 if(t.excludedUnits!==undefined&&!Array.isArray(t.excludedUnits))throw Error('略过片段记录无效');if(t.schemaVersion!==3&&!t.plan.length&&t.excludedUnits?.length)throw Error('没有结构时不能保留略过片段');
 if(t.schemaVersion===3)validateDocument(t,units);else if(t.book!==undefined)throw Error('旧任务不能包含整份材料进度');
 const plannedUnits=t.book?units.filter(u=>t.book!.chunks.some(c=>t.book!.planned.includes(c.id)&&c.unitIds.includes(u.id))):units;
 if(t.plan.length){const checked=parseTaskStructure(JSON.stringify({sections:t.plan,excludedUnits:t.excludedUnits}),plannedUnits,preferences,t.schemaVersion===3,true).plan;if(checked.some((s,i)=>s.id!==t.plan[i].id))throw Error('结构编号无效');}
 else if(t.schemaVersion===3&&plannedUnits.length&&(!t.excludedUnits||!sameIds(t.excludedUnits.map(x=>x.unitId),plannedUnits.map(u=>u.id))))throw Error('已处理的批次缺少来源覆盖');
 if(t.schemaVersion===3&&!t.plan.length&&plannedUnits.length)parseTaskStructure(JSON.stringify({sections:[],excludedUnits:t.excludedUnits}),plannedUnits,preferences,true,true);
 if(t.schemaVersion>=2)validateTrial(t);else if(t.trial!==undefined)throw Error('旧任务不能包含试拆状态');
 const pids=new Set(t.plan.map(s=>s.id));if(t.generated.some(id=>!pids.has(id))||new Set(t.generated).size!==t.generated.length)throw Error('批次记录无效');
 const ids=new Set<string>();for(const c of t.cards){if(ids.has(c.id))throw Error('卡片编号重复');ids.add(c.id);const section=t.plan.find(s=>s.id===c.sectionId);if(!section||t.schemaVersion===1&&!t.generated.includes(c.sectionId)||!new RegExp('^'+section.id+'-c([1-9][0-9]{0,2})$').test(c.id)||Number(c.id.slice(section.id.length+2))>section.count)throw Error('卡片不属于已完成批次');plainLabel(c.title,'卡片标题');bounded(c.body,'卡片正文',preferences.mode==='outline'?1000:4000,preferences.mode==='excerpt');unitIds(c.unitIds,new Set(section.unitIds));if(t.trial){const slot=t.trial.slots.find(s=>s.id===c.id);if(!slot||!sameIds(c.unitIds,slot.unitIds))throw Error('卡片来源与固定计划不符');}if(!['create','skip','reuse'].includes(c.mode)||c.mode==='reuse'&&(!safePath(c.reusePath)||!c.reusePath.endsWith('.md')))throw Error('卡片处理方式无效');if(!Array.isArray(c.links)||c.links.length>8)throw Error('卡片关联无效');if(preferences.mode==='excerpt'){validateQuotes(c.quotes,c.unitIds,units,t.source.text);bounded(taskCardBody(t.source.text,c),'摘录与说明',4000);}else if(c.quotes!==undefined)throw Error('摘录与模式不一致');}
 if(t.trial&&!sameIds(t.generated,completedSections(t)))throw Error('主题进度与已生成卡片不符');
 for(const id of t.generated){const cards=t.cards.filter(c=>c.sectionId===id),section=t.plan.find(s=>s.id===id)!;if(cards.length!==section.count)throw Error('已完成批次的卡片数不一致');const covered=new Set(cards.flatMap(c=>c.unitIds));if(section.unitIds.some(id=>!covered.has(id)))throw Error('已完成批次遗漏来源片段');}
 for(const c of t.cards)for(const l of c.links){if(!ids.has(l.targetId)||l.targetId===c.id||typeof l.approved!=='boolean')throw Error('内部关联无效');plainLabel(l.text,'链接文字');bounded(l.reason,'关联理由',500);}
 const pairs=new Set<string>();for(const c of t.candidates){const pair=c.cardId+'|'+c.path;if(!ids.has(c.cardId)||!safePath(c.path)||!c.path.endsWith('.md')||pairs.has(pair)||typeof c.selected!=='boolean'||!Number.isFinite(c.score))throw Error('候选关联无效');pairs.add(pair);bounded(c.body,'候选正文',12000);if(c.kind!==undefined&&!['extends','prerequisite','example','duplicate','none'].includes(c.kind))throw Error('候选关系类型无效');if(c.reason!==undefined)bounded(c.reason,'关系依据',500);if(c.linkText!==undefined)plainLabel(c.linkText,'关联入口');if(c.approved!==undefined&&typeof c.approved!=='boolean')throw Error('关联确认无效');}
 if(t.preparingSource!==undefined&&(t.preparingSource!==true||t.status!=='draft'||t.plan.length||t.cards.length||t.generated.length||t.artifacts.length||t.written.length))throw Error('材料初始化状态无效');
 if(!['draft','writing','complete'].includes(t.status))throw Error('任务状态无效');bounded(t.error,'任务错误',3000,true);bounded(t.updatedAt,'更新时间',100);for(const warning of t.searchWarnings)bounded(warning,'检索提示',1000);
 if(new Set(t.artifacts.map(a=>a.path)).size!==t.artifacts.length||new Set(t.written).size!==t.written.length)throw Error('重复写入目标');
 for(const a of t.artifacts){if(!(a.path.startsWith(t.cardsRoot+'/'+t.id+'/')&&safePath(a.path)&&a.path.endsWith('.md')||a.path==='Carddesk/packages/'+t.id+'.json'))throw Error('任务写入目标越界');bounded(a.text,'输出文件',100000);}
 if(t.status==='draft'&&(t.artifacts.length||t.written.length))throw Error('草稿不能包含已冻结的写入计划或写入进度，请从备份核对任务记录');
 if(t.written.some(p=>!t.artifacts.some(a=>a.path===p))||t.status!=='draft'&&!t.artifacts.length||t.status==='complete'&&t.written.length!==t.artifacts.length)throw Error('写入进度无效');
 if(JSON.stringify(t).length>(t.schemaVersion===3?16000000:4000000))throw Error(t.schemaVersion===3?'整份任务超过1600万JSON字符，请减少范围':'任务超过 4 MB，请拆分材料');return JSON.parse(JSON.stringify(t));
}
export function newTask(title:string,text:string,originalPath:string,cardsRoot:string,searchRoot:string,focus:string,preferences?:TaskPreferences):CardTask {
 const id=crypto.randomUUID();return validateTask({...(preferences?{preferences:validatePreferences(preferences)}:{}),schemaVersion:1,id,title,focus,cardsRoot,searchRoot,source:{path:'Sources/Carddesk/'+id+'.md',originalPath,text},plan:[],generated:[],cards:[],candidates:[],searchWarnings:[],artifacts:[],written:[],status:'draft',updatedAt:new Date().toISOString(),error:''});
}
export interface BuiltTask {artifacts:TaskArtifact[];manifest:Manifest;cards:Map<string,CardInfo>;}
export function buildTask(task:CardTask):BuiltTask {
 requireExclusionReview(task);
 const t=validateTask(task);if(t.recovery?.failures.some(f=>f.stage!=='task-relations'))throw Error('仍有未补做的材料或卡片，不能标记全文完成或写入；请先补做失败项');if(t.trial&&(!t.trial.approval||t.trial.relations==='pending'))throw Error('请先确认拆法并完成或明确跳过卡片关联建议');if(!t.plan.length||t.generated.length!==t.plan.length)throw Error('请先完成所有批次');
 const selected=t.cards.filter(c=>c.mode!=='skip');if(!selected.length)throw Error('至少保留或复用一张卡片');
 const units=taskSourceUnits(t),cards=new Map<string,CardInfo>(),artifacts:TaskArtifact[]=[];const source=t.source.path;
 const add=(path:string,id:string,role:string,title:string,body:string,locator:string,targets:string[])=>{
  const labels=t.source.import?.locators.filter(l=>units.some(u=>locator.includes('片段 '+u.id+'，')&&u.startLine<=l.endLine&&u.endLine>=l.startLine)).map(l=>l.label)??[];const origin=t.source.import?(role==='entry'?t.source.import.selection+'（所选范围）':labels.length?[...new Set(labels)].join('；'):t.source.import.edited?'人工编辑提取文本，页码需核对':'导入提取文本'):'';
  const elementRefs=t.source.import?.structure&&role!=='entry'?t.source.import.locators.filter(l=>units.some(u=>locator.includes('片段 '+u.id+'，')&&u.startLine<=l.endLine&&u.endLine>=l.startLine)).map(l=>({element:l.elementId,page:l.page,bbox:l.bbox,charspan:l.charspan})):undefined;
  const frontmatter={...(elementRefs?{source_elements:elementRefs}:{}),...(t.preferences?{carddesk_content_mode:t.preferences.mode,carddesk_granularity:t.preferences.granularity,carddesk_scope:t.preferences.scope}:{}),carddesk_schema:1,card_id:id,card_role:role,source_path:source,source_locator:(origin?origin+'；':'')+locator,...(t.source.import?{original_file:t.source.import.assetPath,import_method:t.source.import.edited?'edited':t.source.import.locators.some(l=>l.method==='vision')?'vision-assisted':'text-extracted',original_name:t.source.import.name}:{})};
  const yaml=Object.entries({...frontmatter,carddesk_origin:'material',verification_status:'unverified',task_id:t.id}).map(([key,value])=>key+': '+JSON.stringify(value)).join('\n');
  const text='---\n'+yaml+'\n---\n# '+title+'\n\n> AI 整理，待核对。来源定位对应本任务原文快照。\n\n'+body+'\n';
  artifacts.push({path,text});cards.set(path,{frontmatter,body,links:targets.map(target=>({link:target,target,markdown:true,fragment:false,embedded:false}))});
 };
 for(const c of selected.filter(c=>c.mode==='create')){
  if(/\[\[|!?\[[^\]]*\]\s*\(|^\s{0,3}\[[^\]]+\]:/m.test(c.body))throw Error(c.title+'：请在关联列表配置链接，正文不能自行加入内链');
  const links:string[]=[],targets:string[]=[];
  for(const l of c.links.filter(l=>l.approved)){const target=t.cards.find(other=>other.id===l.targetId)!;if(target.mode==='skip')throw Error(c.title+' 仍关联已排除的卡片，请取消该关联');const path=taskCardPath(t,target);targets.push(path);links.push('[['+path.slice(0,-3)+'|'+l.text+']]');}
  for(const relation of t.candidates.filter(r=>r.cardId===c.id&&r.approved&&r.kind&&r.kind!=='none'&&r.kind!=='duplicate')){if(!relation.reason||!relation.linkText)throw Error('关联检查尚未完成');targets.push(relation.path);links.push('[['+relation.path.slice(0,-3)+'|'+relation.linkText+']]');}
  const locator=c.unitIds.map(id=>{const u=units.find(u=>u.id===id)!;return '片段 '+id+'，第 '+u.startLine+'～'+u.endLine+' 行';}).join('；')+(c.quotes?.length?'；摘录 '+c.quotes.map(r=>'第 '+r.startLine+'～'+r.endLine+' 行').join('、'):'');
  add(taskCardPath(t,c),'task-'+t.id+'-'+c.id,'explanation',c.title,taskCardBody(t.source.text,c)+(links.length?'\n\n'+links.join('\n\n'):''),locator,targets);
 }
 const entry=taskEntryPath(t);let targets=selected.map(c=>taskCardPath(t,c));let body=(t.preferences?.mode==='outline'?'这份大纲围绕“':'这组卡片围绕“')+t.title+'”整理。先选择要理解的问题，再沿解释中的关联逐层展开。原文作为独立快照保留，卡片与关系均需人工核对。\n\n'+selected.map(c=>{const p=t.plan.find(s=>s.id===c.sectionId)!;return p.question+'：[['+taskCardPath(t,c).slice(0,-3)+'|'+c.title+']]';}).join('\n\n');
 if(t.book){targets=[];const chapters:string[]=[];for(const chapter of t.book.outline){const members=selected.filter(c=>t.plan.find(s=>s.id===c.sectionId)?.chapterId===chapter.id);if(!members.length)continue;const path=t.cardsRoot+'/'+t.id+'/目录-'+chapter.id+'.md';const links=members.map(c=>'[['+taskCardPath(t,c).slice(0,-3)+'|'+c.title+']]');add(path,'task-'+t.id+'-'+chapter.id,'entry',chapter.title,chapter.question+'\n\n'+links.join('\n\n'),'全局目录章节 '+chapter.id,members.map(c=>taskCardPath(t,c)));targets.push(path);chapters.push('[['+path.slice(0,-3)+'|'+chapter.title+']]');}body='这份材料按全局目录组织。先展开章节，再按需要阅读知识卡；生成内容仍需核对原文。\n\n'+chapters.join('\n\n');}
 if(t.recovery?.failures.some(f=>f.stage==='task-relations'))body+='\n\n> 部分关联尚未完成，可回到任务记录查看待补做项。';
 add(entry,'task-'+t.id+'-entry','entry',t.title,body,'全文，第 1～'+t.source.text.split('\n').length+' 行',targets);
 const manifest:Manifest={schemaVersion:1,packageId:'task-'+t.id,title:t.title,entry,files:[entry,...artifacts.filter(a=>a.path!==entry).map(a=>a.path)],sources:[source]};
 artifacts.push({path:'Carddesk/packages/'+t.id+'.json',text:JSON.stringify(manifest,null,2)+'\n'});return {artifacts,manifest,cards};
}
export function keywordTerms(text:string):string[]{
 const terms=text.toLowerCase().match(/[a-z0-9]{2,}|[\u3400-\u9fff]{2,}/g)??[],out:string[]=[];
 for(const term of terms){if(/^[a-z0-9]/.test(term))out.push(term);else for(let i=0;i<term.length-1;i++)out.push(term.slice(i,i+2));}
 return [...new Set(out)].filter(t=>!['可以','一个','什么','我们','这个','以及','如何','需要','通过','进行','这些','就是','的是'].includes(t)).slice(0,48);
}


const sameIds=(a:(string|number)[],b:(string|number)[])=>a.length===b.length&&a.every(x=>b.includes(x));
export function completedSections(t:Pick<CardTask,'plan'|'cards'>):string[]{return t.plan.filter(s=>t.cards.filter(c=>c.sectionId===s.id).length===s.count).map(s=>s.id);}
export function newSampleTask(...args:Parameters<typeof newTask>):CardTask {
 const task=newTask(...args);task.schemaVersion=2;task.trial={revision:1,slots:[],sampleIds:[],feedback:'',style:'normal',relations:'pending'};return validateTask(task);
}
export function parseSlotStructure(text:string,t:CardTask,units:SourceUnit[]=taskSourceUnits(t)):{plan:TaskSection[];excludedUnits:ExcludedUnit[];slots:TaskSlot[]}{
 const raw=taskJson(text);if(!Array.isArray(raw.sections))throw Error('缺少主题结构');
 const limit=t.schemaVersion===3?t.book!.maxCards:30;let total=0;
 for(const [i,section] of raw.sections.entries()){
  if(!section||typeof section!=='object'||!Object.prototype.hasOwnProperty.call(section,'cards'))throw new PlanValidationError('plan_field','第'+(i+1)+'个主题缺少cards卡片数组',{themeIndex:i+1,fieldState:'missing',valueType:'undefined'});
  if(!Array.isArray(section.cards))throw new PlanValidationError('plan_field','第'+(i+1)+'个主题的cards必须为数组',{themeIndex:i+1,fieldState:'not-array',valueType:section.cards===null?'null':typeof section.cards as any});
  if(!section.cards.length)throw new PlanValidationError('plan_empty','第'+(i+1)+'个主题的cards为空；请规划卡片或明确处理该主题来源',{themeIndex:i+1,actualCount:0,fieldState:'empty'});
  total+=section.cards.length;if(total>limit)throw new PlanValidationError('plan_budget','卡片计划合计'+total+'张，超过任务总量上限'+limit,{themeIndex:i+1,actualCount:total,limit});
 }
 const structure=parseTaskStructure(JSON.stringify({sections:raw.sections.map((s:any)=>({...s,count:s.cards.length})),excludedUnits:raw.excludedUnits}),units,taskPreferences(t),t.schemaVersion===3);
 const slots:TaskSlot[]=[];for(const [i,s] of structure.plan.entries()){
  const covered=new Set<number>();for(const [j,c] of raw.sections[i].cards.entries()){
   plainLabel(c.title,'计划卡片标题');plainLabel(c.question,'计划卡片问题',500);unitIds(c.unitIds,new Set(s.unitIds));if(!['concept','example','reasoning','boundary','overview'].includes(c.kind))throw Error('计划卡片类型无效');c.unitIds.forEach((id:number)=>covered.add(id));slots.push({id:s.id+'-c'+(j+1),sectionId:s.id,title:c.title,question:c.question,unitIds:c.unitIds,kind:c.kind});
  }if(s.unitIds.some(id=>!covered.has(id)))throw Error('卡片计划遗漏主题来源片段');
 }return {...structure,slots};
}
export function defaultSampleIds(slots:TaskSlot[]):string[]{
 if(!slots.length)return [];const first=slots.find(s=>s.kind==='concept')??slots[0];const second=slots.find(s=>s.sectionId!==first.sectionId&&s.kind!==first.kind)??slots.find(s=>s.sectionId!==first.sectionId)??slots.find(s=>s.id!==first.id&&s.kind!==first.kind)??slots.find(s=>s.id!==first.id);return [first.id,...(second?[second.id]:[])];
}
export function trialSignature(t:CardTask,examples:TaskCard[]):string {
 const flow=t.trial!;const value=JSON.stringify({...(t.book?{document:{chunks:t.book.chunks,outline:t.book.outline,maxCards:t.book.maxCards}}:{}),source:t.source,preferences:taskPreferences(t),focus:t.focus,plan:t.plan,excludedUnits:t.excludedUnits??[],revision:flow.revision,slots:flow.slots,sampleIds:flow.sampleIds,feedback:flow.feedback,style:flow.style,examples});return binaryHash(new TextEncoder().encode(value).buffer as ArrayBuffer);
}
export function trialRevision(t:CardTask):TrialRevision {
 const {previous,approval,...trial}=t.trial!;return JSON.parse(JSON.stringify({...(t.recovery?{recovery:t.recovery}:{}),...(t.book?{book:t.book}:{}),preferences:taskPreferences(t),focus:t.focus,plan:t.plan,excludedUnits:t.excludedUnits,cards:t.cards,generated:t.generated,trial}));
}
function validateTrial(t:CardTask):void {
 const f=t.trial;if(!f||!Number.isSafeInteger(f.revision)||f.revision<1||!Array.isArray(f.slots)||f.slots.length>(t.schemaVersion===3?300:30)||!Array.isArray(f.sampleIds)||f.sampleIds.length>2||new Set(f.sampleIds).size!==f.sampleIds.length||!['normal','concise'].includes(f.style)||!['pending','suggested','skipped'].includes(f.relations))throw Error('试拆状态无效');bounded(f.feedback,'试拆补充要求',1000,true);
 const seen=new Set<string>();for(const section of t.plan){const slots=f.slots.filter(s=>s.sectionId===section.id);if(slots.length!==section.count)throw Error('卡片计划与主题数量不符');const covered=new Set<number>();for(const [i,s] of slots.entries()){if(s.id!==section.id+'-c'+(i+1)||seen.has(s.id))throw Error('计划卡片身份无效');seen.add(s.id);plainLabel(s.title,'计划标题');plainLabel(s.question,'计划问题',500);unitIds(s.unitIds,new Set(section.unitIds));s.unitIds.forEach(id=>covered.add(id));if(!['concept','example','reasoning','boundary','overview'].includes(s.kind))throw Error('计划卡片类型无效');}if(section.unitIds.some(id=>!covered.has(id)))throw Error('计划遗漏来源片段');}
 if(seen.size!==f.slots.length||f.sampleIds.some(id=>!seen.has(id)))throw Error('试拆选择不在计划中');
 if(!f.approval){if(t.cards.some(c=>!f.sampleIds.includes(c.id))||t.status!=='draft'||t.artifacts.length||t.written.length||f.relations!=='pending')throw Error('尚未确认拆法，不能批量生成、关联或写入');if(t.cards.some(c=>c.links.length||c.mode!=='create'))throw Error('样卡阶段不能配置关联或复用');}
 else {
  requireExclusionReview(t);const a=f.approval;if(!['sample','direct'].includes(a.route)||!Array.isArray(a.examples)||a.examples.length>2||a.route==='direct'&&a.examples.length||a.route==='sample'&&(!f.sampleIds.length||!sameIds(a.examples.map(c=>c.id),f.sampleIds)))throw Error('拆法确认记录无效');
  if(t.book&&t.book.planned.length!==t.book.chunks.length)throw Error('请先完成全局目录与全部批次计划');
  if(a.signature!==trialSignature(t,a.examples))throw Error('已确认拆法与当前设置不符');
  if(a.examples.some(c=>!t.cards.some(other=>other.id===c.id)))throw Error('已确认样卡丢失');
  if(a.examples.length)validateTask({...t,...(t.book?{book:{...t.book,linksDone:[]}}:{}),cards:a.examples,generated:completedSections({...t,cards:a.examples}),candidates:[],artifacts:[],written:[],status:'draft',trial:{...f,approval:undefined,previous:undefined,relations:'pending'}});
 }
 if(f.relations!=='pending'&&t.cards.length!==f.slots.length)throw Error('卡片未完成，不能完成关联阶段');
 if(f.previous){const old=f.previous;if(!old.trial||'previous' in old.trial||'approval' in old.trial)throw Error('上一轮试拆不能嵌套历史或确认记录');validateTask({...t,recovery:old.recovery,preferences:old.preferences,focus:old.focus,plan:old.plan,excludedUnits:old.excludedUnits,cards:old.cards,generated:old.generated,...(old.book?{book:old.book}:{}),candidates:[],artifacts:[],written:[],status:'draft',trial:old.trial});}
}
export function parseSlotCards(text:string,t:CardTask,selected:TaskSlot[]):TaskCard[]{
 const raw=taskJson(text);if(!Array.isArray(raw.cards)||raw.cards.length!==selected.length)throw Error('返回数量与待生成卡片不符');
 const seen=new Set<string>();const cards:TaskCard[]=raw.cards.map((c:any)=>{const slot=selected.find(s=>s.id===c.id);if(!slot||seen.has(c.id))throw Error('返回了重复或未请求的卡片编号');seen.add(c.id);
  if(!Array.isArray(c.unitIds)||!sameIds(c.unitIds,slot.unitIds))throw Error('返回卡片来源与计划不符');if(!Array.isArray(c.links)||c.links.length)throw Error('生成正文时暂不配置关联，完整生成后另行建议');
  const section={id:slot.sectionId,title:slot.title,question:slot.question,count:1,unitIds:slot.unitIds};const parsed=parseTaskBatch(JSON.stringify({cards:[c]}),section,[],{preferences:taskPreferences(t),source:t.source.text,document:t.schemaVersion===3})[0];return {...parsed,id:slot.id};
 });return selected.map(slot=>cards.find(c=>c.id===slot.id)!);
}

export function documentChunks(units:SourceUnit[],chapters?:OriginalTaskChapter[]):DocumentChunk[]{
 if(chapters){const out:DocumentChunk[]=[];for(const c of chapters)for(const part of documentChunks(units.filter(u=>c.unitIds.includes(u.id))))out.push({id:'b'+(out.length+1),unitIds:part.unitIds});if(out.length>100)throw Error('整份材料超过100个处理批次，请缩小范围');return out;}
 const chunks:DocumentChunk[]=[];let ids:number[]=[],length=0;
 const flush=()=>{if(ids.length)chunks.push({id:'b'+(chunks.length+1),unitIds:ids});ids=[];length=0;};
 for(const unit of units){if(ids.length&&(ids.length>=40||length+unit.text.length>18000))flush();ids.push(unit.id);length+=unit.text.length;}flush();
 if(chunks.length>100)throw Error('整份材料超过100个处理批次，请缩小范围');return chunks;
}
export function originalOutline(b:DocumentWorkflow):DocumentChapter[]{return (b.originalChapters??[]).map(c=>({id:c.id,title:c.title,question:'本章原文说明了什么？',chunkIds:b.chunks.filter(part=>part.unitIds.every(id=>c.unitIds.includes(id))).map(part=>part.id)}));}
export function newDocumentTask(title:string,text:string,originalPath:string,cardsRoot:string,searchRoot:string,focus:string,preferences?:TaskPreferences,maxCards=120,provenance?:MaterialProvenance):CardTask {
 const source={path:'',originalPath,text},id=crypto.randomUUID();source.path='Sources/Carddesk/'+id+'.md';const units=sourceUnits(text,true);if(provenance)validateProvenance(provenance,text,true);const originalChapters=provenance?.structure?.chapters.map((c,i)=>({id:'ch'+(i+1),title:c.title,unitIds:units.filter(u=>u.startLine>=c.startLine&&u.endLine<=c.endLine).map(u=>u.id)}));const chunks=documentChunks(units,originalChapters);if(provenance)Object.assign(source,{import:provenance});
 return validateTask({schemaVersion:3,id,title,focus,cardsRoot,searchRoot,source,preferences:preferences??defaultPreferences(),plan:[],generated:[],cards:[],candidates:[],searchWarnings:[],artifacts:[],written:[],status:'draft',updatedAt:new Date().toISOString(),error:'',trial:{revision:1,slots:[],sampleIds:[],feedback:'',style:'normal',relations:'pending'},book:{...(originalChapters?{originalChapters}:{}),chunks,digests:[],outline:[],planned:[],linksDone:[],maxCards}});
}
function validateDocument(t:CardTask,units:SourceUnit[]){
 const b=t.book;if(!b||!Number.isInteger(b.maxCards)||b.maxCards<1||b.maxCards>300||!Array.isArray(b.chunks)||!Array.isArray(b.digests)||!Array.isArray(b.outline)||!Array.isArray(b.planned)||!Array.isArray(b.linksDone))throw Error('整份材料进度无效');
 if(b.originalChapters){const expected=t.source.import?.structure?.chapters.map((c,i)=>({id:'ch'+(i+1),title:c.title,unitIds:units.filter(u=>u.startLine>=c.startLine&&u.endLine<=c.endLine).map(u=>u.id)}));if(!expected||JSON.stringify(expected)!==JSON.stringify(b.originalChapters)||b.originalChapters.some(c=>!c.unitIds.length)||b.originalChapters.flatMap(c=>c.unitIds).join(',')!==units.map(u=>u.id).join(','))throw Error('原书章节与来源片段不符');}else if(t.source.import?.structure)throw Error('原书章节任务缺少固定结构');
 if(JSON.stringify(b.chunks)!==JSON.stringify(documentChunks(units,b.originalChapters)))throw Error('处理批次与原文不符');
 const ids=b.chunks.map(c=>c.id),seen=new Set<string>();for(const d of b.digests){if(!ids.includes(d.chunkId)||seen.has(d.chunkId))throw Error('批次摘要身份无效');seen.add(d.chunkId);bounded(d.summary,'目录线索',800);}
 if(b.outline.length>50)throw Error('全局目录最多50章');const assigned=new Set<string>();for(const [i,c]of b.outline.entries()){if(c.id!=='ch'+(i+1)||!Array.isArray(c.chunkIds)||!c.chunkIds.length)throw Error('全局目录身份无效');plainLabel(c.title,'章节标题');plainLabel(c.question,'章节问题',500);for(const id of c.chunkIds){if(!ids.includes(id)||assigned.has(id))throw Error('全局目录遗漏或重复分配批次');assigned.add(id);}}
 if(b.originalChapters&&b.outline.length&&JSON.stringify(b.outline)!==JSON.stringify(originalOutline(b)))throw Error('原书章节目录已变化');
 if(b.outline.length&&((!b.originalChapters&&seen.size!==ids.length)||assigned.size!==ids.length))throw Error('全局目录需覆盖全部批次');
 if(new Set(b.planned).size!==b.planned.length||b.planned.some(id=>!ids.includes(id))||b.planned.length&&!b.outline.length||new Set(b.linksDone).size!==b.linksDone.length||b.linksDone.some(id=>!t.cards.some(c=>c.id===id)))throw Error('整份材料检查点无效');
 for(const section of t.plan){const chapter=b.outline.find(c=>c.id===section.chapterId);if(!chapter||!b.chunks.some(c=>chapter.chunkIds.includes(c.id)&&b.planned.includes(c.id)&&section.unitIds.every(id=>c.unitIds.includes(id))))throw Error('主题与全局章节或批次不符');}
 if(b.planning)validateDocumentPlanning(t,units);
 if(b.parked!==undefined){if(!Array.isArray(b.parked)||b.parked.length>b.chunks.length||new Set(b.parked.map(p=>p.chunkId)).size!==b.parked.length)throw Error('暂缓规划记录无效');for(const p of b.parked){if(p.chunkId===b.planning?.chunkId)throw Error('暂缓规划重复');validateDocumentPlanning({...t,book:{...b,planning:rebasePlanning(p,t.plan.length)}},units);}}

 if(!t.trial?.approval&&b.linksDone.length)throw Error('确认拆法前不能检查整份关联');
 if(t.cards.length>b.maxCards||t.plan.reduce((n,s)=>n+s.count,0)>b.maxCards)throw Error('卡片超过已选择的总量上限');
}

function validateDocumentPlanning(t:CardTask,units:SourceUnit[]){
 const b=t.book!,p=b.planning!,chunk=b.chunks.find(c=>c.id===p.chunkId),chapter=b.outline.find(c=>c.chunkIds.includes(p.chunkId));
 if(!chunk||!chapter||b.planned.includes(chunk.id)||!Array.isArray(p.sections)||!Array.isArray(p.slots)||!Array.isArray(p.excludedUnits)||t.trial?.approval)throw Error('分段规划状态无效');
 const parsed=parseTaskStructure(JSON.stringify({sections:p.sections,excludedUnits:p.excludedUnits}),units.filter(u=>chunk.unitIds.includes(u.id)),taskPreferences(t),true,true),index=b.chunks.indexOf(chunk),budget=Math.floor(b.maxCards/b.chunks.length)+(index<b.maxCards%b.chunks.length?1:0),themes=Math.max(1,Math.min(10,Math.floor(100/b.chunks.length)));
 if(p.sections.length>themes||p.sections.reduce((n,s)=>n+s.count,0)>budget||p.slots.length>budget||t.plan.length+p.sections.length>100)throw Error('分段规划超过主题或卡片预算');
 for(const [i,s]of p.sections.entries()){if(s.id!=='p'+(t.plan.length+i+1)||s.chapterId!==chapter.id||parsed.plan[i].count!==s.count)throw Error('分段规划主题身份无效');const slots=p.slots.filter(x=>x.sectionId===s.id);if(slots.length>s.count)throw Error('分段卡片计划超量');for(const [j,c]of slots.entries()){if(c.id!==s.id+'-c'+(j+1))throw Error('分段卡片编号不连续');plainLabel(c.title,'计划标题');plainLabel(c.question,'计划问题',500);unitIds(c.unitIds,new Set(s.unitIds));if(!['concept','example','reasoning','boundary','overview'].includes(c.kind))throw Error('分段卡片类型无效');}if(slots.length===s.count&&s.unitIds.some(id=>!slots.some(c=>c.unitIds.includes(id))))throw Error('分段卡片计划遗漏主题来源');}
 if(new Set(p.slots.map(c=>c.id)).size!==p.slots.length||p.slots.some(c=>!p.sections.some(s=>s.id===c.sectionId)))throw Error('分段卡片身份重复或越界');
}

export function rebasePlanning(p:DocumentPlanning,offset:number):DocumentPlanning {
 const ids=new Map(p.sections.map((s,i)=>[s.id,'p'+(offset+i+1)]));const first=p.sections.length?Number(p.sections[0].id.slice(1)):0;
 if(p.sections.some((s,i)=>s.id!=='p'+(first+i))||new Set(p.sections.map(s=>s.id)).size!==p.sections.length||p.slots.some(c=>!ids.has(c.sectionId)||!new RegExp('^'+c.sectionId+'-c[1-9][0-9]{0,2}$').test(c.id)))throw Error('暂缓规划身份无效');
 return {...p,sections:p.sections.map(s=>({...s,id:ids.get(s.id)!})),slots:p.slots.map(c=>({...c,sectionId:ids.get(c.sectionId)!,id:ids.get(c.sectionId)!+c.id.slice(c.sectionId.length)}))};
}
