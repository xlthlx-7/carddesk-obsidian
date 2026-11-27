import {TaskPreferences,defaultPreferences,preferenceLabels,preferencesSummary,taskCardBody,quoteText} from './task-options';
import {MaterialImports} from './material-import';
import {MaterialRecord,MaterialProvenance,supportedMaterial,MATERIAL_EXTENSIONS} from './material-types';
import {App, Component, MarkdownRenderer, Modal, Notice, TFile} from 'obsidian';
import {CardTask, sourceUnits, buildTask, taskEntryPath, TaskCard, taskPreferences} from './card-task-model';
import {SampleTaskEngine as CardTaskEngine, newSampleTask as newTrialTask, TrialAdjustment} from './sample-task-engine';
import {Choose} from './path-dialogs';
import {Validation} from './protocol-validator';
import {displayMarkdown} from './chat-markdown';
export class CardTaskModal extends Modal {
 private operation=new AbortController();private task:CardTask|null=null;private working=false;private closed=false;private error='';private preview:Validation|null=null;private cancelRequested=false;private disclosures=new Map<string,boolean>();
 private imported:MaterialRecord|null=null;private importedBase='';private provenance:MaterialProvenance|undefined;private importFrom='1';private importTo='1';
 private trialKey='';private trialNote='';private trialAdjustment:TrialAdjustment='custom';private sampleSelection=new Set<string>();private previewComponents:Component[]=[];private renderEpoch=0;
 private optionsTaskId='';private optionsDraft=defaultPreferences();private optionsFocus='';
 private form={preferences:defaultPreferences(),title:'',text:'',originalPath:'',cardsRoot:'Cards/Generated',searchRoot:'',focus:''};
 constructor(app:App,private engine:CardTaskEngine,private openReading:(file:TFile)=>Promise<void>,private ended:()=>void,private initial?:TFile,private materials?:MaterialImports){super(app);}
 async onOpen(){this.closed=false;this.modalEl.addClass('carddesk-task-modal');this.render();if(this.initial)await this.run(()=>this.importFile(this.initial!));}
 private button(host:HTMLElement,text:string,work:()=>Promise<void>,primary=false){const b=host.createEl('button',{text,cls:primary?'mod-cta':''});b.disabled=this.working;b.onclick=()=>{void this.run(work);};return b;}
 private async run(work:()=>Promise<void>){if(this.working||this.closed)return;this.working=true;this.cancelRequested=false;this.operation=new AbortController();this.error='';if(this.task)this.task.error='';this.render();try{await work();}catch(e){this.error=String(e);}finally{this.working=false;if(!this.closed)this.render();}}
 private field(host:HTMLElement,label:string,value:string,change:(value:string)=>void,rows=0,disabled=false){
  const row=host.createDiv({cls:'carddesk-task-field'});row.createEl('label',{text:label});const input=rows?row.createEl('textarea'):row.createEl('input',{type:'text'});input.value=value;input.setAttribute('aria-label',label);input.disabled=this.working||disabled;if(input.tagName==='TEXTAREA')(input as HTMLTextAreaElement).rows=rows;input.oninput=()=>change(input.value);return input;
 }
 private select(host:HTMLElement,label:string,value:string,options:Record<string,string>,change:(value:string)=>void,disabled=false){
  const row=host.createDiv({cls:'carddesk-task-field'});row.createEl('label',{text:label});const input=row.createEl('select');input.setAttribute('aria-label',label);for(const [id,text] of Object.entries(options)){const option=input.createEl('option',{text});option.value=id;}input.value=value;input.disabled=this.working||disabled;input.onchange=()=>{if(this.working||disabled)return;change(input.value);this.render();};
 }
 private renderPreferences(host:HTMLElement,p:TaskPreferences,disabled=false){
  const grid=host.createDiv({cls:'carddesk-task-preferences'});
  this.select(grid,'内容模式',p.mode,preferenceLabels.mode,v=>p.mode=v as TaskPreferences['mode'],disabled);
  this.select(grid,'拆分颗粒度',p.granularity,preferenceLabels.granularity,v=>p.granularity=v as TaskPreferences['granularity'],disabled);
  this.select(grid,'内容范围',p.scope,preferenceLabels.scope,v=>p.scope=v as TaskPreferences['scope'],disabled);
  for(const [key,text] of [['keepExamples','保留案例'],['keepReasoning','保留论证过程']] as const){const label=grid.createEl('label',{cls:'carddesk-task-option'}),check=label.createEl('input',{type:'checkbox'});label.appendText(text);check.checked=p[key];check.disabled=this.working||disabled;check.onchange=()=>{p[key]=check.checked;};}
  host.createEl('p',{text:({explain:'解释卡片可忠实转述；颗粒度影响分组和建议长度，结构建议出来后仍可调整卡数。',excerpt:'原文由程序按快照行号直接摘录，说明另列；PDF扫描文字仍需对照原件。每卡最多4000字符，不代表全文照搬。',outline:'每主题生成1张简短纲要卡，只列要点和关系；案例与论证只列提示，不展开完整解释。'})[p.mode],cls:'carddesk-chat-muted'});
 }
 private renderTaskPreferences(el:HTMLElement,t:CardTask,disabled:boolean){
  if(this.optionsTaskId!==t.id){this.optionsTaskId=t.id;this.optionsDraft={...taskPreferences(t)};this.optionsFocus=t.focus;}
  const detail=el.createEl('details');detail.dataset.taskKey='preferences';detail.createEl('summary',{text:'整理方式：'+preferencesSummary(taskPreferences(t))});this.renderPreferences(detail,this.optionsDraft,disabled);
  this.field(detail,this.optionsDraft.scope==='focus'?'指定问题（必填）':'整理重点（可选）',this.optionsFocus,v=>this.optionsFocus=v,2,disabled);
  if(!disabled)this.button(detail,t.plan.length?'应用设置并清除旧结构':'应用整理设置',async()=>{await this.engine.configure(t,this.optionsDraft,this.optionsFocus);this.optionsTaskId='';this.preview=null;});
  detail.createEl('p',{text:disabled?'已确认拆法或生成旧版卡片，整理设置锁定；需要其他模式请新建任务。':'修改后点击应用；旧结构会清除，不会自动调用模型。',cls:'carddesk-chat-muted'});
 }
 private progress=()=>{if(!this.closed)this.render();};
 private async saveEdits(task:CardTask){await this.engine.store.save(task);if(this.cancelRequested||this.closed)throw Error('已停止');}
 private edit(change:()=>void,invalidate=true){const task=this.task;if(!task||this.working||task.status!=='draft')return;change();if(invalidate){task.candidates=[];task.searchWarnings=[];for(const card of task.cards)if(card.mode==='reuse'){card.mode='create';delete card.reusePath;}}this.preview=null;task.error='';task.updatedAt=new Date().toISOString();}
 private setImported(r:MaterialRecord){this.imported=r;this.importFrom=String(r.from);this.importTo=String(r.to);this.form.text='';this.form.title=r.name.replace(/\.[^.]+$/,'');this.form.originalPath=r.originalPath;this.importedBase='';this.provenance=undefined;}
 private async importFile(file:TFile){
  if(['md','txt'].includes(file.extension.toLowerCase())){if(file.stat.size>90000)throw Error('正文最多30000字符，请拆分材料');const text=await this.app.vault.read(file);sourceUnits(text);this.imported=null;this.provenance=undefined;this.form.title=file.basename;this.form.text=text;this.form.originalPath=file.path;return;}
  if(!this.materials)throw Error('文件导入服务未就绪');if(file.stat.size>30000000)throw Error('单个文件最多30MB');this.setImported(await this.materials.start(file.name,await this.app.vault.readBinary(file),file.path,this.operation.signal));
 }
 private async importExternal(file:File){if(!this.materials)throw Error('文件导入服务未就绪');if(file.size>30000000)throw Error('单个文件最多30MB');this.setImported(await this.materials.start(file.name,await file.arrayBuffer(),'',this.operation.signal));}
 private adopt(){if(!this.imported||!this.materials)throw Error('未选择导入文件');const result=this.materials.flatten(this.imported);this.form.text=result.text;this.importedBase=result.text;this.provenance=result.provenance;this.form.originalPath=this.imported.originalPath;}
 private renderImport(el:HTMLElement){
  const r=this.imported;if(!r||!this.materials)return;const panel=el.createDiv({cls:'carddesk-import-panel'});panel.createEl('h3',{text:'文件内容预览：'+r.name});panel.createEl('p',{text:'共 '+r.pageCount+' 个页/条目，当前选择 '+r.from+'～'+r.to+'。原文件副本已保留；未选择的范围不会导入。'});
  for(const warning of r.warnings)panel.createEl('p',{text:warning,cls:'carddesk-chat-muted'});
  this.field(panel,'起始页/条目',this.importFrom,v=>this.importFrom=v);this.field(panel,'结束页/条目',this.importTo,v=>this.importTo=v);
  this.button(panel,'本地提取所选范围',async()=>{this.form.text='';this.provenance=undefined;await this.materials!.extract(r,Number(this.importFrom),Number(this.importTo));});
  const visual=['pdf','png','jpg','jpeg','webp'].includes(r.extension);
  if(visual)this.button(panel,'识别勾选页（发送图片给当前 AI 服务）',async()=>{this.form.text='';this.provenance=undefined;await this.materials!.recognize(r);});
  if(!r.pages.length)panel.createEl('p',{text:'先提取所选范围。图片不会在这一步发送给模型。'});
  for(const page of r.pages){const row=panel.createDiv({cls:'carddesk-import-page'});row.createEl('strong',{text:page.label+' · '+({text:'本地文字',vision:'模型识别，待核对',empty:'空白/待识别'})[page.method]});
   if(visual){const label=row.createEl('label'),check=label.createEl('input',{type:'checkbox'});check.checked=page.selected;check.disabled=this.working;label.appendText('将此页图片交给当前 AI 服务识别'+(page.needsVision?'（文字不足，建议识别）':''));check.onchange=()=>{const selected=check.checked;void this.run(()=>this.materials!.selectPage(r,page.index,selected));};}
   const preview=row.createEl('details');preview.dataset.taskKey='import-page:'+page.index;preview.createEl('summary',{text:'查看提取/识别内容'});preview.createEl('pre',{text:page.text||'尚无文字；空白页可调整范围，扫描页可勾选识别。'});for(const warning of page.warnings)row.createEl('p',{text:warning,cls:'carddesk-chat-muted'});
  }
  this.button(panel,'使用所选内容填入原文',async()=>{this.adopt();});panel.createEl('p',{text:'使用前核对文字、表格和识别缺口；图片识别是单独的模型请求。后续拆卡会发送提取文本。修改提取文本后，原页码自动定位将改为需人工核对。',cls:'carddesk-chat-muted'});
 }
 private async create(){
  if(this.provenance&&this.imported&&this.materials)await this.materials.asset(this.imported);const f=this.form,task=newTrialTask(f.title,f.text,f.originalPath,f.cardsRoot,f.searchRoot,f.focus,f.preferences);if(this.provenance)task.source.import=f.text===this.importedBase?this.provenance:{...this.provenance,locators:[],edited:true};if(this.engine.store.list().length>=100)throw Error('任务已达100个，请先在文件中整理旧任务');
  task.preparingSource=true;this.task=task;this.preview=null;await this.engine.store.prepareSource(task,()=>this.closed||this.cancelRequested);
 }
 private render(){
  if(this.closed)return;this.renderEpoch++;for(const c of this.previewComponents)c.unload();this.previewComponents=[];const el=this.contentEl,scrollTop=el.scrollTop;for(const detail of Array.from(el.querySelectorAll<HTMLDetailsElement>('details[data-task-key]')))this.disclosures.set(detail.dataset.taskKey!,detail.open);try{el.empty();el.addClass('carddesk-task');
  const header=el.createDiv({cls:'carddesk-task-heading'});header.createEl('h2',{text:'整理材料为卡片'});
  if(this.task)this.button(header,'返回任务列表',async()=>{await this.engine.store.save(this.task!);this.task=null;this.preview=null;});
  el.createEl('p',{text:'在接页里规划、拆卡和检查关联，确认后进入渐进阅读。',cls:'carddesk-chat-muted'});
  if(this.working){const status=el.createDiv({cls:'carddesk-task-progress'});status.setAttribute('role','status');status.createEl('span',{text:'正在处理，请保留任务窗口；关闭会停止模型请求，已保存批次可恢复。'});const stop=status.createEl('button',{text:'停止当前操作'});stop.onclick=()=>{this.cancelRequested=true;this.operation.abort();if(this.task)this.engine.stop(this.task.id);if(this.imported)this.materials?.stop(this.imported.id);};}
  const error=this.error||this.task?.error;if(error){const status=el.createEl('p',{text:error,cls:'carddesk-task-error'});status.setAttribute('role','alert');}
  if(!this.task){this.renderStart(el);return;}const t=this.task,frozen=t.status!=='draft';
  if(!frozen&&this.engine.providerChange(t)){el.createEl('p',{text:'AI 服务或模型已变化。确认后，后续材料与生成请求将发送给当前服务；已有样卡和结果保留。'});this.button(el,'确认后续使用当前 AI 服务',()=>this.engine.approveProvider(t));}
  el.createEl('h3',{text:t.title});el.createEl('p',{text:'已生成 '+t.generated.length+' / '+t.plan.length+' 批 · '+t.cards.length+' 张草稿'+(frozen?' · 已写入 '+t.written.length+' / '+t.artifacts.length+' 个文件':''),cls:'carddesk-chat-muted'});
  if(t.ai){const history=el.createEl('details');history.createEl('summary',{text:'AI 调用记录 · '+t.ai.history.length+' 次'});for(const r of t.ai.history.slice(-10))history.createEl('p',{text:r.at+' · '+r.provider.model+' · '+({pending:'未确认完成，需手动核对/重试',complete:'请求完成',error:'请求失败或停止'})[r.status]});}
  this.renderTaskPreferences(el,t,frozen||(t.trial?!!t.trial.approval:!!t.generated.length)||!!t.preparingSource);
  const source=el.createEl('details');source.dataset.taskKey='source';source.createEl('summary',{text:'原文快照与处理范围'});source.createEl('p',{text:t.source.path+(t.source.originalPath?'（导入自 '+t.source.originalPath+'）':'（粘贴材料）')});source.createEl('p',{text:'快照创建后不改原文件；模型会接收所处理批次的原文。已有卡片目录：'+(t.searchRoot||'未指定，不扫描全库')});source.createEl('pre',{text:t.source.text});
  if(t.preparingSource){el.createEl('p',{text:'原文快照尚未完成保存，任务已保留；继续保存后再生成结构。'});this.button(el,'继续保存材料',()=>this.engine.store.prepareSource(t,()=>this.closed||this.cancelRequested),true);return;}
  if(!t.plan.length){el.createEl('p',{text:'先生成知识结构；这一步将原文和整理重点发送给当前 AI 服务。'});this.button(el,'生成结构建议',()=>this.engine.plan(t),true);if(t.trial?.previous)this.button(el,'恢复上一轮拆法与样卡（不调用模型）',async()=>{await this.engine.restorePrevious(t);this.optionsTaskId='';});return;}
  const next=t.plan.find(p=>!t.generated.includes(p.id));
  if(t.trial){if(this.renderTrial(el,t))return;}else {
  const structure=el.createEl('details');structure.dataset.taskKey='structure';structure.open=!t.generated.length;structure.createEl('summary',{text:'1. 确认知识结构'});
  for(const section of t.plan){const row=structure.createDiv({cls:'carddesk-task-section'});row.createEl('strong',{text:section.id});const disabled=frozen||!!t.generated.length;
   const title=this.field(row,'主题标题 '+section.id,section.title,v=>this.edit(()=>section.title=v),0,disabled);
   const question=this.field(row,'核心问题 '+section.id,section.question,v=>this.edit(()=>section.question=v),2,disabled);
   const ids=this.field(row,'来源片段 '+section.id,section.unitIds.join(','),v=>this.edit(()=>section.unitIds=v.split(',').map(x=>Number(x.trim()))),0,disabled);
   const count=this.field(row,'卡片数量 '+section.id,String(section.count),v=>this.edit(()=>section.count=Number(v)),0,disabled||taskPreferences(t).mode==='outline');
   for(const input of [title,question,ids,count])input.onchange=()=>{void this.run(()=>this.engine.store.save(t));};
  }
  if(!t.generated.length){const units=structure.createEl('details');units.dataset.taskKey='units';units.createEl('summary',{text:'核对片段编号（纳入与略过需覆盖原文，不能重复分配）'});for(const u of sourceUnits(t.source.text)){units.createEl('h4',{text:'片段 '+u.id+' · 第'+u.startLine+'～'+u.endLine+'行'});units.createEl('pre',{text:u.text});}}
  if(t.excludedUnits?.length){const omitted=el.createEl('details');omitted.dataset.taskKey='excluded';omitted.createEl('summary',{text:'未纳入的原文片段（'+t.excludedUnits.length+'段，请核对）'});for(const excluded of t.excludedUnits){const u=sourceUnits(t.source.text).find(u=>u.id===excluded.unitId)!;omitted.createEl('p',{text:'片段'+u.id+'：'+excluded.reason});omitted.createEl('pre',{text:u.text});}omitted.createEl('p',{text:'范围不合适时，调整指定问题或切回全文，再重新生成结构。'});}
  el.createEl('h3',{text:'2. 分批生成与编辑'});
  if(next&&!frozen)this.button(el,'确认结构并生成下一批：'+next.title+'（'+next.count+'张）',async()=>{await this.saveEdits(t);await this.engine.generate(t);this.preview=null;},true);
  if(t.generated.length&&!next)el.createEl('p',{text:'全部批次已生成。可编辑或排除卡片，再检查关联。'});
  }
  for(const card of t.cards)this.renderCard(el,t,card,frozen);
  if(!t.cards.length||next)return;
  el.createEl('h3',{text:'3. 已有卡片关联检查'});
  if(!frozen){const scope=this.field(el,'已有卡片目录（留空不检索）',t.searchRoot,v=>this.edit(()=>t.searchRoot=v));scope.onchange=()=>{void this.run(()=>this.engine.store.save(t));};el.createEl('p',{text:'关键词检索只在此目录本地执行。每张新卡最多展示3个候选；勾选后点击“检查候选关联”才会发送候选全文。每次最多8个候选对。',cls:'carddesk-chat-muted'});
   this.button(el,'本地关键词检索',async()=>{await this.saveEdits(t);await this.engine.findCandidates(t);this.preview=null;});
   this.button(el,'检查选中候选的关联（发送给当前 AI 服务）',async()=>{await this.saveEdits(t);await this.engine.inspectRelations(t);this.preview=null;});
  }
  for(const warning of t.searchWarnings)el.createEl('p',{text:warning,cls:'carddesk-chat-muted'});
  for(const c of t.candidates){const row=el.createDiv({cls:'carddesk-task-candidate'});row.createEl('strong',{text:(t.cards.find(card=>card.id===c.cardId)?.title??c.cardId)+' ↔ '+c.path});
   const selection=row.createEl('label');const check=selection.createEl('input',{type:'checkbox'});check.checked=c.selected;check.disabled=this.working||frozen;selection.appendText('选择正文进行关联检查');check.onchange=()=>{if(check.checked&&t.candidates.filter(c=>c.selected).length>=8){check.checked=false;new Notice('每次最多8个候选对');return;}c.selected=check.checked;void this.run(()=>this.engine.store.save(t));};
   const body=row.createEl('details');body.dataset.taskKey='candidate:'+c.cardId+':'+c.path;body.createEl('summary',{text:'查看候选全文（关键词得分 '+c.score+'）'});body.createEl('pre',{text:c.body});
   if(c.kind){const names={extends:'补充解释',prerequisite:'前提',example:'例子',duplicate:'内容重复',none:'无明确关系'};row.createEl('p',{text:names[c.kind]+'：'+c.reason});
    if(c.kind==='duplicate'&&!frozen)this.button(row,'复用这张已有卡（不新建重复卡）',async()=>{const card=t.cards.find(card=>card.id===c.cardId)!;card.mode='reuse';card.reusePath=c.path;this.preview=null;await this.engine.store.save(t);});
    else if(c.kind!=='none'&&c.kind!=='duplicate'){const label=row.createEl('label'),approval=label.createEl('input',{type:'checkbox'});approval.checked=!!c.approved;approval.disabled=this.working||frozen;label.appendText('采用此关联：'+c.linkText);approval.onchange=()=>{c.approved=approval.checked;this.preview=null;void this.run(()=>this.engine.store.save(t));};}
   }
  }
  if(next)return;
  el.createEl('h3',{text:'4. 校验、预览并确认写入'});
  if(t.status==='complete'){el.createEl('p',{text:'任务已完成，入口和卡片文件已保存。'});this.button(el,'打开渐进阅读入口',async()=>{const f=this.app.vault.getAbstractFileByPath(taskEntryPath(t));if(!(f instanceof TFile))throw Error('入口文件已移动或删除');await this.openReading(f);this.close();},true);return;}
  if(!frozen)this.button(el,'保存编辑并预览写入计划',async()=>{await this.engine.store.save(t);this.preview=await this.engine.validate(t);});
  if(this.preview||frozen){
   if(this.preview)for(const issue of this.preview.issues)el.createEl('p',{text:(issue.level==='error'?'错误':'提示')+' · '+issue.path+'：'+issue.message,cls:issue.level==='error'?'carddesk-task-error':'carddesk-chat-muted'});
   try{const artifacts=t.artifacts.length?t.artifacts:buildTask(t).artifacts.map(a=>a.path.endsWith('.md')?{...a,text:displayMarkdown(a.text)}:a);el.createEl('p',{text:'将创建 '+artifacts.length+' 个文件。仅写新卡、入口及清单，不改写已有卡和原文件。原文快照与任务记录此前已保存。'});
    for(const a of artifacts){const detail=el.createEl('details');detail.dataset.taskKey='artifact:'+a.path;detail.createEl('summary',{text:a.path+(t.written.includes(a.path)?'（已写入）':'')});detail.createEl('pre',{text:a.text});}
    if(!this.preview?.issues.some(i=>i.level==='error'))this.button(el,frozen?'确认继续未完成写入':'确认创建卡片包',async()=>{await this.engine.publish(t);this.preview=null;},true);
   }catch(e){el.createEl('p',{text:String(e),cls:'carddesk-task-error'});}
  }
  }finally{for(const detail of Array.from(el.querySelectorAll<HTMLDetailsElement>('details[data-task-key]')))if(this.disclosures.has(detail.dataset.taskKey!))detail.open=this.disclosures.get(detail.dataset.taskKey!)!;el.scrollTop=scrollTop;}
 }
 private renderCard(el:HTMLElement,t:CardTask,c:TaskCard,frozen:boolean){
  const row=el.createEl('details',{cls:'carddesk-task-card'});row.dataset.taskKey='card:'+c.id;row.createEl('summary',{text:c.id+' · '+c.title+(c.mode==='skip'?'（已排除）':c.mode==='reuse'?'（复用已有卡）':'')});
  const include=row.createEl('label'),check=include.createEl('input',{type:'checkbox'});check.checked=c.mode!=='skip';check.disabled=this.working||frozen;include.appendText('保留在阅读入口');check.onchange=()=>{c.mode=check.checked?'create':'skip';delete c.reusePath;this.preview=null;void this.run(()=>this.engine.store.save(t));};
  if(c.mode==='reuse')row.createEl('p',{text:'复用：'+c.reusePath+'。取消再勾选“保留”可恢复新建。'});
  if(c.quotes?.length){row.createEl('p',{text:'原文摘录（只读，来自本任务快照）'});for(const range of c.quotes){row.createEl('small',{text:'快照第'+range.startLine+'～'+range.endLine+'行'});row.createEl('pre',{text:quoteText(t.source.text,range)});}}
  const title=this.field(row,'卡片标题 '+c.id,c.title,v=>this.edit(()=>c.title=v),0,frozen),body=this.field(row,(taskPreferences(t).mode==='excerpt'?'摘录说明（可空） ':'卡片正文 ')+c.id,c.body,v=>this.edit(()=>c.body=v),8,frozen);
  for(const input of [title,body])input.onchange=()=>{void this.run(()=>this.engine.store.save(t));};row.createEl('small',{text:'来源：'+c.unitIds.map(id=>{const u=sourceUnits(t.source.text).find(u=>u.id===id)!;return '片段'+id+' 第'+u.startLine+'～'+u.endLine+'行';}).join('；')});
  for(const link of c.links){const label=row.createEl('label'),check=label.createEl('input',{type:'checkbox'});check.checked=link.approved;check.disabled=this.working||frozen;label.appendText(link.text+' → '+(t.cards.find(other=>other.id===link.targetId)?.title??link.targetId)+'（'+link.reason+'）');check.onchange=()=>{link.approved=check.checked;this.preview=null;void this.run(()=>this.engine.store.save(t));};}
 }
 private samplePreview(host:HTMLElement,t:CardTask,c:TaskCard,editable:boolean){
  const detail=host.createEl('details',{cls:'carddesk-sample-card'});detail.dataset.taskKey='sample:'+c.id;detail.open=!t.trial?.approval;detail.createEl('summary',{text:c.title+' · '+c.id});
  const preview=detail.createDiv({cls:'markdown-rendered carddesk-sample-body'});const component=new Component();component.load();this.previewComponents.push(component);const epoch=this.renderEpoch;
  void MarkdownRenderer.render(this.app,displayMarkdown(taskCardBody(t.source.text,c)),preview,t.source.path,component).catch(()=>{if(!this.closed&&epoch===this.renderEpoch)preview.setText(taskCardBody(t.source.text,c));});
  const source=detail.createEl('details');source.createEl('summary',{text:'来源与核对'});for(const unit of sourceUnits(t.source.text).filter(u=>c.unitIds.includes(u.id))){source.createEl('small',{text:'快照第'+unit.startLine+'～'+unit.endLine+'行'});source.createEl('pre',{text:unit.text});}
  if(editable){const edits=detail.createEl('details');edits.dataset.taskKey='sample-edit:'+c.id;edits.createEl('summary',{text:'编辑这张样卡（只修改本卡）'});
   const title=this.field(edits,'样卡标题 '+c.id,c.title,v=>this.edit(()=>c.title=v)),body=this.field(edits,taskPreferences(t).mode==='excerpt'?'样卡摘录说明（可空） '+c.id:'样卡正文 '+c.id,c.body,v=>this.edit(()=>c.body=v),8);
   if(c.quotes?.length)edits.createEl('p',{text:'引文由快照直接提取，编辑框只修改说明；调整引文范围请重新试拆。'});
   for(const input of [title,body])input.onchange=()=>{void this.run(()=>this.engine.store.save(t));};this.button(edits,'保存修改并刷新预览',()=>this.engine.store.save(t));
  }
 }
 private renderTrial(el:HTMLElement,t:CardTask):boolean {
  const f=t.trial!,locked=!!f.approval||t.status!=='draft',key=t.id+':'+f.revision;
  if(this.trialKey!==key){this.trialKey=key;this.trialNote=f.feedback;this.trialAdjustment='custom';this.sampleSelection=new Set(f.sampleIds);}
  el.createEl('p',{text:'预计 '+t.plan.length+' 个主题、'+f.slots.length+' 张卡片；已保存 '+t.cards.length+' 张'+(f.approval?' · 拆法已确认':''),cls:'carddesk-trial-summary'});
  if(t.excludedUnits?.length){const omitted=el.createEl('details');omitted.dataset.taskKey='trial-excluded';omitted.createEl('summary',{text:'未纳入的原文片段（'+t.excludedUnits.length+'段，请核对）'});for(const x of t.excludedUnits){omitted.createEl('p',{text:'片段'+x.unitId+'：'+x.reason});omitted.createEl('pre',{text:sourceUnits(t.source.text).find(u=>u.id===x.unitId)!.text});}}
  el.createEl('p',{text:'表达方式：'+(f.style==='concise'?'精简解释与说明，保留前提及边界':'标准解释与说明'),cls:'carddesk-chat-muted'});
  const structure=el.createEl('details');structure.dataset.taskKey='trial-structure';structure.open=!t.cards.length;structure.createEl('summary',{text:locked?'查看卡片结构':'预计结构与试拆对象（选择1～2张）'});
  for(const section of t.plan){const row=structure.createDiv({cls:'carddesk-task-section'});row.createEl('h4',{text:section.title+' · '+section.count+'张'});row.createEl('p',{text:section.question});
   if(!locked&&!t.cards.length){const edit=row.createEl('details');edit.dataset.taskKey='section-edit:'+section.id;edit.createEl('summary',{text:'调整主题标题与问题'});for(const input of [this.field(edit,'主题标题 '+section.id,section.title,v=>this.edit(()=>section.title=v)),this.field(edit,'主题问题 '+section.id,section.question,v=>this.edit(()=>section.question=v),2)])input.onchange=()=>{void this.run(()=>this.engine.store.save(t));};}
   for(const slot of f.slots.filter(s=>s.sectionId===section.id)){const label=row.createEl('label',{cls:'carddesk-sample-choice'}),check=label.createEl('input',{type:'checkbox'});check.checked=this.sampleSelection.has(slot.id);check.disabled=this.working||locked;check.setAttribute('aria-label','试拆 '+slot.title);label.appendText(slot.title+' — '+slot.question);check.onchange=()=>{if(check.checked&&this.sampleSelection.size>=2){check.checked=false;new Notice('最多选择2张样卡，请先取消一张');return;}check.checked?this.sampleSelection.add(slot.id):this.sampleSelection.delete(slot.id);};row.createEl('small',{text:'来源片段：'+slot.unitIds.join('、')});if(!locked&&!t.cards.length){const detail=row.createEl('details');detail.dataset.taskKey='slot-edit:'+slot.id;detail.createEl('summary',{text:'调整本卡标题与问题'});for(const input of [this.field(detail,'计划标题 '+slot.id,slot.title,v=>this.edit(()=>slot.title=v)),this.field(detail,'计划问题 '+slot.id,slot.question,v=>this.edit(()=>slot.question=v),2)])input.onchange=()=>{void this.run(()=>this.engine.store.save(t));};}}
  }
  if(!locked){
   const guidance=el.createEl('p',{text:'推荐先试拆，看过内容再确定颗粒度；也可以按当前设置直接生成全部卡片。模型调用消耗账户额度，确认保存到知识库前仍会预览。',cls:'carddesk-chat-muted'});
   for(const c of t.cards)this.samplePreview(el,t,c,true);
   const sampleReady=f.sampleIds.length>0&&f.sampleIds.every(id=>t.cards.some(c=>c.id===id));
   const chooseAndSample=async()=>{await this.saveEdits(t);await this.engine.selectSamples(t,[...this.sampleSelection]);await this.engine.sample(t,this.progress);};
   const actions=el.createDiv({cls:'carddesk-task-actions'});
   this.button(actions,t.cards.length?'继续试拆／按新选择试拆':'先试拆样卡（推荐）',chooseAndSample,!sampleReady);
   if(!t.cards.length)this.button(actions,'不试拆，直接生成全部 '+f.slots.length+' 张',async()=>{await this.saveEdits(t);await this.engine.generateAll(t,'direct',this.progress);});
   else if(sampleReady)this.button(actions,'按这个标准生成剩余 '+(f.slots.length-t.cards.length)+' 张',async()=>{if(this.sampleSelection.size!==f.sampleIds.length||f.sampleIds.some(id=>!this.sampleSelection.has(id)))throw Error('试拆对象已调整，请先按新选择试拆');await this.saveEdits(t);await this.engine.generateAll(t,'sample',this.progress);},true);
   if(!t.cards.length){structure.before(guidance);structure.before(actions);}
   if(f.slots.length===t.cards.length&&sampleReady){const confirm=actions.lastElementChild;if(confirm?.tagName==='BUTTON')confirm.textContent='确认样卡并建议卡片关联';}
   if(t.cards.length){
    const feedback=el.createDiv({cls:'carddesk-trial-feedback'});feedback.createEl('h3',{text:'调整拆法'});const choices=feedback.createDiv({cls:'carddesk-task-actions'});
    const labels:Record<TrialAdjustment,string>={finer:'拆得更细',original:'多保留原文',concise:'减少解释',custom:'仅补充要求'};
    for(const adjustment of ['finer','original','concise'] as TrialAdjustment[]){const b=this.button(choices,labels[adjustment],async()=>{});b.setAttribute('aria-pressed',String(this.trialAdjustment===adjustment));b.onclick=()=>{if(this.working)return;this.trialAdjustment=this.trialAdjustment===adjustment?'custom':adjustment;this.render();};}
    const messages:Record<TrialAdjustment,string>={finer:'将按更具体的问题重新规划，预计卡数可能增加；不会拆散必要论证。',original:'将切换为原文摘录：程序直接取快照原文，说明另列；已有样卡会重新试拆。',concise:'将减少铺垫、类比和重复说明，保留结论、前提及边界；不自动切换为大纲。',custom:'补充要求会用于重新规划及后续生成；尚未调用模型。'};
    feedback.createEl('p',{text:messages[this.trialAdjustment]});const note=this.field(feedback,'补充要求（最多900字符）',this.trialNote,v=>this.trialNote=v,3);note.maxLength=900;
    this.button(feedback,'按调整重新试拆',async()=>{await this.saveEdits(t);await this.engine.refineTrial(t,this.trialAdjustment,this.trialNote,this.progress);this.optionsTaskId='';this.preview=null;});
   }
   if(f.previous)this.button(el,'恢复上一轮拆法与样卡（不调用模型）',async()=>{await this.engine.restorePrevious(t);this.optionsTaskId='';this.preview=null;});
   return true;
  }
  el.createEl('p',{text:f.approval?.route==='sample'?'已确认的样卡会直接保留，后续仅生成缺失卡片；样卡只示范表达方式，各卡事实仍依据各自原文。':'已跳过试拆，按确认时的结构和设置生成。',cls:'carddesk-chat-muted'});
  if(t.cards.length<f.slots.length){
   for(const c of t.cards)this.samplePreview(el,t,c,false);
   this.button(el,'继续生成剩余 '+(f.slots.length-t.cards.length)+' 张',()=>this.engine.generateAll(t,'resume',this.progress),true);return true;
  }
  if(f.relations==='pending'){
   el.createEl('p',{text:'全部卡片正文已保存，内部关联建议尚未完成。重试只处理关联，不重做卡片。'});
   this.button(el,'重试卡片关联建议',()=>this.engine.generateAll(t,'resume',this.progress),true);this.button(el,'跳过内部关联建议，继续核对',()=>this.engine.skipInternalRelations(t));return true;
  }
  if(f.relations==='skipped')el.createEl('p',{text:'本任务已明确跳过内部关联建议；阅读入口仍链接到全部保留卡片。'});
  el.createEl('h3',{text:'卡片草稿与关联核对'});return false;
 }
 private renderStart(el:HTMLElement){
  const actions=el.createDiv({cls:'carddesk-task-actions'});
  this.button(actions,'从库内选择材料',async()=>{new Choose(this.app,this.app.vault.getFiles().filter(f=>supportedMaterial(f.extension)).map(f=>({id:f.path,name:f.path})),path=>{void this.run(async()=>{const f=this.app.vault.getAbstractFileByPath(path);if(f instanceof TFile)await this.importFile(f);});},'选择单篇材料').open();});
  this.button(actions,'继续已保存任务',async()=>{const items=await Promise.all(this.engine.store.list().map(async f=>{let title=f.basename;try{const raw=JSON.parse(await this.app.vault.read(f));if(typeof raw.title==='string')title=raw.title.slice(0,120);}catch{}return {id:f.path,name:title+' · '+new Date(f.stat.mtime).toLocaleString()};}));new Choose(this.app,items,path=>{void this.run(async()=>{const id=path.split('/').pop()!.replace(/\.json$/,'');if(this.engine.busy(id))throw Error('该任务正在停止，请稍后再打开');this.task=await this.engine.store.load(path);this.preview=null;});},'选择已保存拆卡任务').open();});
  if(this.materials){const chooser=actions.createEl('input',{type:'file'});chooser.accept=MATERIAL_EXTENSIONS.map(e=>'.'+e).join(',');chooser.setAttribute('aria-label','从电脑选择材料');chooser.disabled=this.working;chooser.onchange=()=>{const file=chooser.files?.[0];if(file)void this.run(()=>this.importExternal(file));};
   this.button(actions,'继续文件提取/识别',async()=>{const files=this.materials!.list(),items=await Promise.all(files.map(async f=>{let name=f.basename;try{name=JSON.parse(await this.app.vault.read(f)).name??name;}catch{}return {id:f.path,name};}));new Choose(this.app,items,path=>{void this.run(async()=>{const id=path.split('/').pop()!.replace(/\.json$/,'');if(this.materials!.busy(id))throw Error('识别正在停止，请稍后再打开');this.setImported(await this.materials!.load(path));});},'选择文件识别记录').open();});
  }
  const options=el.createEl('details');options.dataset.taskKey='new-preferences';options.open=true;options.createEl('summary',{text:'如何整理这份材料'});this.renderPreferences(options,this.form.preferences);
  this.renderImport(el);
  this.field(el,'任务标题',this.form.title,v=>this.form.title=v);
  this.field(el,'原文（可直接粘贴，最多30000字符）',this.form.text,v=>{this.form.text=v;this.form.originalPath='';},12);
  this.field(el,this.form.preferences.scope==='focus'?'指定问题（必填）':'整理重点（可选）',this.form.focus,v=>this.form.focus=v,2);
  this.field(el,'新卡根目录',this.form.cardsRoot,v=>this.form.cardsRoot=v);
  this.field(el,'已有卡片目录（可选，关键词搜索范围）',this.form.searchRoot,v=>this.form.searchRoot=v);
  el.createEl('p',{text:'创建任务会保存原文快照和任务文件；不会改写导入的原文件。单任务最多60个片段、30张卡，每批1～10张。模型使用设置中的 AI 服务；结构、批次原文与前批草稿会发送给模型，关联候选需另行勾选。支持PDF、图片、DOCX/PPTX/XLSX及常见文本；扫描页/图片需另行确认识别。整本书自动处理和向量检索不在本版范围。',cls:'carddesk-chat-muted'});
  this.button(el,'保存材料并开始规划',()=>this.create(),true);
 }
 onClose(){this.closed=true;this.renderEpoch++;for(const c of this.previewComponents)c.unload();this.previewComponents=[];this.cancelRequested=true;this.operation.abort();if(this.imported)this.materials?.stop(this.imported.id);if(this.task){if(this.engine.busy(this.task.id))this.engine.stop(this.task.id);else if(!this.working)void this.engine.store.save(this.task).catch(e=>new Notice('任务保存失败：'+String(e)));}this.contentEl.empty();this.ended();}
}
