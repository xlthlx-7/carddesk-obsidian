import {diagnostics,exportDiagnostics} from './diagnostics';
import {TaskPreferences,defaultPreferences,preferenceLabels,preferencesSummary,taskCardBody,quoteText} from './task-options';
import {MaterialImports} from './material-import';
import {MaterialRecord,MaterialProvenance,supportedMaterial,MATERIAL_EXTENSIONS,validateMaterial} from './material-types';
import {App, Component, MarkdownRenderer, Modal, Notice, TFile} from 'obsidian';
import {CardTask, pageNumberOnly, pendingExclusions, sourceUnits, buildTask, taskEntryPath, TaskCard, taskPreferences,validateTask,taskSourceUnits,newDocumentTask} from './card-task-model';
import {DocumentTaskEngine as CardTaskEngine} from './document-task-engine';
import {newSampleTask as newTrialTask, TrialAdjustment} from './sample-task-engine';
import {Choose} from './path-dialogs';
import {Validation} from './protocol-validator';
import {displayMarkdown} from './chat-markdown';
export class CardTaskModal extends Modal {
 private recovery:{saved:string;next:string;cost:string}|null=null;
 private operation=new AbortController();private task:CardTask|null=null;private working=false;private closed=false;private error='';private preview:Validation|null=null;private cancelRequested=false;private disclosures=new Map<string,boolean>();
 private imported:MaterialRecord|null=null;private importedBase='';private provenance:MaterialProvenance|undefined;private importFrom='1';private importTo='1';
 private trialKey='';private trialNote='';private trialAdjustment:TrialAdjustment='custom';private sampleSelection=new Set<string>();private previewComponents:Component[]=[];private renderEpoch=0;
 private importPage=0;private optionsMaxCards=120;private revealExclusions=false;
 private startStage:'prepare'|'method'='prepare';private footer!:HTMLElement;private pasteMode=false;private allowMissing=false;
 private optionsTaskId='';private optionsDraft=defaultPreferences();private optionsFocus='';
 private form={maxCards:120,preferences:defaultPreferences(),title:'',text:'',originalPath:'',cardsRoot:'Cards/Generated',searchRoot:'',focus:''};
 constructor(app:App,private engine:CardTaskEngine,private openReading:(file:TFile)=>Promise<void>,private ended:()=>void,private initial?:TFile,private materials?:MaterialImports){super(app);}
 async onOpen(){this.closed=false;this.modalEl.addClass('carddesk-task-modal');this.render();if(this.initial)await this.run(()=>this.importFile(this.initial!));}
 private button(host:HTMLElement,text:string,work:()=>Promise<void>,primary=false,effect:'local'|'model'|'write'='local'){const b=(primary&&this.footer?this.footer:host).createEl('button',{text,cls:primary?'mod-cta':''});b.disabled=this.working;b.onclick=()=>{void this.run(work,effect);};return b;}
 private async run(work:()=>Promise<void>,effect:'local'|'model'|'write'='local'){
  if(this.working||this.closed)return;this.working=true;this.cancelRequested=false;this.operation=new AbortController();this.error='';this.recovery=null;if(this.task)this.task.error='';this.render();
  try{await work();}catch(e){this.error=String(e);}finally{
   if(!this.closed&&(this.error||this.cancelRequested)){if(!this.error)this.error='已停止后续操作';await this.recoveryInfo(effect);}
   this.working=false;if(!this.closed)this.render();
  }
 }
 /** Read durable facts without resetting the store's expected-byte conflict guard. */
 private async recoveryInfo(effect:'local'|'model'|'write'|'unknown'='unknown'){
  let saved='尚未确认有可恢复的任务或导入记录；当前文字与设置请先保留。',next='按具体原因修正后，重新执行当前步骤。',cost=effect==='model'||effect==='unknown'?'失败或停止的模型请求也可能计费；再次生成、试拆、检查关联或识别会发送新请求，未落盘结果可能需要重新生成。':'当前操作在本地处理，不调用模型。之后若选择生成或识别，仍会产生模型用量。';
  const path=this.task?this.engine.store.path(this.task.id):this.imported?'Carddesk/imports/'+this.imported.id+'.json':'';
  if(path){try{
   const file=this.app.vault.getAbstractFileByPath(path);if(!(file instanceof TFile))throw Error('记录不存在');const raw=JSON.parse(await this.app.vault.read(file));
   if(this.task){const t=validateTask(raw);if(t.id!==this.task.id)throw Error('身份不符');
    saved='任务记录中已有 '+t.cards.length+' 张卡片草稿；'+(t.status==='draft'?'尚未确认写入卡片文件。':'已记录写入 '+t.written.length+' / '+t.artifacts.length+' 个文件。');
    if(t.preparingSource){saved='任务初始化记录已保存；原文快照尚未确认保存完成。';next='点击“继续保存材料”。保存完成后再生成结构。';cost='继续保存材料不调用模型；之后确认生成结构才发送新请求。';}
    else if(t.status==='complete'){next='文件已保存；点击“打开渐进阅读入口”。入口若被移动或删除，请先恢复文件。';cost='打开阅读不调用模型，也不会重新生成或写入卡片。';}
    else if(t.status==='writing'){next='先解决存储或文件冲突问题，再点击“确认继续写入并阅读”。已有文件会核对，一致则复用，不同内容拒绝覆盖；已写文件不会自动删除。';cost='继续写入只使用已冻结内容，不调用模型；可能存在已创建但尚未记入进度的文件，续写时会核对。';}
    else if(t.book&&t.book.planned.length!==t.book.chunks.length)next='点击“继续全局目录与批次规划”；已保存的目录线索、章节与批次计划保留，不重做已完成步骤。';
    else if(pendingExclusions(t).length)next='点击底部“核对材料取舍”，查看原文和理由后明确确认；不同意可重新规划，不会自动略过。';
    else if(!t.plan.length)next='点击“生成结构建议”继续；已保存的原文快照保留。';
    else if(t.trial&&!t.trial.approval)next='继续试拆缺失的样卡，或调整拆法；已有完整样卡可确认后继续。';
    else if(t.trial?.relations==='pending'&&t.cards.length===t.trial.slots.length)next='点击“重试卡片关联建议”，只处理关联；也可明确跳过后核对保存，不重做正文。';
    else if(t.plan.some(p=>!t.generated.includes(p.id)))next='继续生成缺失卡片或下一批；已成功落盘的正文按任务进度复用。';
    else next='继续核对草稿与关联，再预览并确认保存；本地预览不会重新生成卡片。';
   }else{const r=validateMaterial(raw);if(r.id!==this.imported!.id)throw Error('身份不符');saved='导入记录已有 '+r.pages.filter(p=>p.text.trim()).length+' 页/条目文字；原文件副本路径已记录。';next='检查现有文字与页码；本地提取未完成时继续提取，需识别图片时重新勾选并确认发送。已有识别文字可直接核对采用。';}
  }catch{saved='无法确认磁盘中的恢复记录；不能保证当前显示的结果已经保存。';next='检查存储权限、空间及记录是否被移动或修改，保留当前文字，再从最近任务重新打开核对；不要直接覆盖冲突文件。';}}
  if(/外部修改|已变化|不同内容|移走|已移动|丢失|不一致/.test(this.error||this.task?.error||''))next='先核对具体原因中的文件，恢复正确快照或从备份核对冲突；再从最近任务重新打开。不要通过反复重试覆盖不同内容。';
  const cause=this.error||this.task?.error||'';
  if(/密钥|API Key|鉴权|认证|\b401\b|\b403\b/.test(cause))next='先到设置 → 接页 → AI 服务核对密钥与服务权限，再返回任务。'+next;
  else if(/\b429\b|限流|频率|额度不足/.test(cause))next='先检查服务额度或等待限流解除，不要连续重试。'+next;
  else if(/无法连接|网络|连接超时|请求超时|证书|ECONN|ENOTFOUND|ETIMEDOUT/.test(cause))next='先检查 AI 服务地址、网络及代理设置，恢复后手动继续。'+next;
  if(this.closed)return;this.recovery={saved,next,cost};
 }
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
  if(this.optionsTaskId!==t.id){this.optionsTaskId=t.id;this.optionsDraft={...taskPreferences(t)};this.optionsFocus=t.focus;this.optionsMaxCards=t.book?.maxCards??120;}
  const detail=el.createEl('details');detail.dataset.taskKey='preferences';detail.createEl('summary',{text:'整理方式：'+preferencesSummary(taskPreferences(t))});this.renderPreferences(detail,this.optionsDraft,disabled);
  this.field(detail,this.optionsDraft.scope==='focus'?'指定问题（必填）':'整理重点（可选）',this.optionsFocus,v=>this.optionsFocus=v,2,disabled);
  if(t.book)this.field(detail,'卡片总量上限（1～300）',String(this.optionsMaxCards),v=>this.optionsMaxCards=Number(v),0,disabled);
  if(!disabled)this.button(detail,t.plan.length?'应用设置并清除旧结构':'应用整理设置',async()=>{if(t.book)await this.engine.configureDocument(t,this.optionsDraft,this.optionsFocus,this.optionsMaxCards);else await this.engine.configure(t,this.optionsDraft,this.optionsFocus);this.optionsTaskId='';this.preview=null;});
  detail.createEl('p',{text:disabled?'已确认拆法或生成旧版卡片，整理设置锁定；需要其他模式请新建任务。':'修改后点击应用；旧结构会清除，不会自动调用模型。',cls:'carddesk-chat-muted'});
 }
 private progress=()=>{if(!this.closed)this.render();};
 private async saveEdits(task:CardTask){await this.engine.store.save(task);if(this.cancelRequested||this.closed)throw Error('已停止');}
 private edit(change:()=>void,invalidate=true){const task=this.task;if(!task||this.working||task.status!=='draft')return;change();if(invalidate){task.candidates=[];task.searchWarnings=[];for(const card of task.cards)if(card.mode==='reuse'){card.mode='create';delete card.reusePath;}}this.preview=null;task.error='';task.updatedAt=new Date().toISOString();}
 private setImported(r:MaterialRecord){this.importPage=0;this.imported=r;this.importFrom=String(r.from);this.importTo=String(r.to);this.form.text='';this.form.title=r.name.replace(/\.[^.]+$/,'');this.form.originalPath=r.originalPath;this.importedBase='';this.provenance=undefined;this.allowMissing=false;this.startStage='prepare';}
 private async importFile(file:TFile){
  if(['md','txt'].includes(file.extension.toLowerCase())){if(file.stat.size>90000)throw Error('正文最多30000字符，请拆分材料');const text=await this.app.vault.read(file);sourceUnits(text);this.imported=null;this.provenance=undefined;this.form.title=file.basename;this.form.text=text;this.form.originalPath=file.path;return;}
  if(!this.materials)throw Error('文件导入服务未就绪');if(file.stat.size>30000000)throw Error('单个文件最多30MB');this.setImported(await this.materials.start(file.name,await this.app.vault.readBinary(file),file.path,this.operation.signal));await this.extractImport();
 }
 private async importExternal(file:File){if(!this.materials)throw Error('文件导入服务未就绪');if(file.size>30000000)throw Error('单个文件最多30MB');this.setImported(await this.materials.start(file.name,await file.arrayBuffer(),'',this.operation.signal));await this.extractImport();}
 private adopt(){if(!this.imported||!this.materials)throw Error('未选择导入文件');const result=this.materials.flatten(this.imported,this.allowMissing);this.form.text=result.text;this.importedBase=result.text;this.provenance=result.provenance;this.form.originalPath=this.imported.originalPath;}
 private async extractImport(){
  if(!this.imported||!this.materials)throw Error('未选择材料');if(this.closed||this.cancelRequested)throw Error('已停止');
  this.form.text='';this.provenance=undefined;this.importPage=0;await this.materials.extract(this.imported,Number(this.importFrom),Number(this.importTo),this.progress);
  if(this.closed||this.cancelRequested)throw Error('已停止');this.allowMissing=false;if(this.imported.pages.length&&this.imported.pages.every(p=>p.method!=='empty'&&p.text.trim()))this.adopt();
 }
 private renderImport(el:HTMLElement){
  const r=this.imported;if(!r||!this.materials)return;const panel=el.createDiv({cls:'carddesk-import-panel'});
  panel.createEl('h3',{text:r.name});panel.createEl('p',{text:'已提取 '+r.pages.length+' / '+(r.to-r.from+1)+' 页/条目 · 范围 '+r.from+'～'+r.to+'，共 '+r.pageCount+' 页/条目'});
  const range=panel.createEl('details');range.dataset.taskKey='import-range';range.createEl('summary',{text:'调整页码与查看导入说明'});
  this.field(range,'起始页/条目',this.importFrom,v=>this.importFrom=v);this.field(range,'结束页/条目',this.importTo,v=>this.importTo=v);
  this.button(range,'应用范围并本地提取',()=>this.extractImport());if(r.extension==='pdf')this.button(range,'使用整份 PDF（自动分批）',async()=>{await this.materials!.documentRange(r);this.importFrom='1';this.importTo=String(r.pageCount);this.importPage=0;await this.extractImport();});for(const warning of r.warnings)range.createEl('p',{text:warning,cls:'carddesk-chat-muted'});
  const visual=['pdf','png','jpg','jpeg','webp'].includes(r.extension),selected=r.pages.filter(p=>p.selected).length;
  if(r.processing==='document')panel.createEl('p',{text:'整份 PDF：逐页保存提取进度，采用文字最多100万字符；后续自动分批规划与生成。'});
  if(r.pages.length>20){panel.createEl('p',{text:'当前显示第'+(this.importPage+1)+'～'+Math.min(this.importPage+20,r.pages.length)+'条，共'+r.pages.length+'条；识别确认中的页数包含所有勾选页。'});if(this.importPage>0)this.button(panel,'上一组页面',async()=>{this.importPage=Math.max(0,this.importPage-20);});if(this.importPage+20<r.pages.length)this.button(panel,'下一组页面',async()=>{this.importPage+=20;});}
  for(const page of r.pages.slice(this.importPage,this.importPage+20)){const row=panel.createEl('details',{cls:'carddesk-import-page'});row.dataset.taskKey='import-page:'+page.index;
   row.createEl('summary',{text:page.label+' · '+({text:'本地文字',vision:'模型识别，待核对',empty:'待识别或空白'})[page.method]});row.createEl('pre',{text:page.text||'尚无文字，可识别图片或明确略过。'});
   if(visual){const label=row.createEl('label'),check=label.createEl('input',{type:'checkbox'});check.checked=page.selected;check.disabled=this.working;label.appendText('识别此页图片');check.onchange=()=>{const value=check.checked;void this.run(()=>this.materials!.selectPage(r,page.index,value));};}
   for(const warning of page.warnings)row.createEl('p',{text:warning,cls:'carddesk-chat-muted'});
  }
  if(visual&&selected){panel.createEl('p',{text:'将把勾选的 '+selected+' 页图片发送给设置中的 AI 服务；会产生模型用量。'});this.button(panel,'确认发送并识别 '+selected+' 页图片',async()=>{this.form.text='';this.provenance=undefined;await this.materials!.recognize(r,this.progress);if(this.allowMissing||r.pages.every(p=>p.method!=='empty'&&p.text.trim()))this.adopt();},false,'model');}
  if(r.pages.some(p=>!p.text.trim())){const label=panel.createEl('label'),check=label.createEl('input',{type:'checkbox'});check.checked=this.allowMissing;check.disabled=this.working;label.appendText('只使用已有文字，略过未识别或空白页');check.onchange=()=>{const value=check.checked;void this.run(async()=>{this.allowMissing=value;this.form.text='';this.provenance=undefined;if(value)this.adopt();});};}
  if(r.pages.length!==r.to-r.from+1)this.button(panel,'继续本地提取',()=>this.extractImport());
  panel.createEl('small',{text:'识别内容需要核对。后续拆卡只发送采用的文字；原文件副本保留在库内。'});
 }
 private assertActive(){if(this.closed||this.cancelRequested)throw Error('已停止');}
 private async openTaskReading(t:CardTask){
  if(this.closed||this.cancelRequested)return;const file=this.app.vault.getAbstractFileByPath(taskEntryPath(t));if(!(file instanceof TFile))throw Error('入口文件已移动或删除');await this.openReading(file);if(!this.closed)this.close();
 }
 private async create(){
  if(this.provenance&&this.imported&&this.materials)await this.materials.asset(this.imported);const f=this.form,task=this.imported?.processing==='document'?newDocumentTask(f.title,f.text,f.originalPath,f.cardsRoot,f.searchRoot,f.focus,f.preferences,f.maxCards):newTrialTask(f.title,f.text,f.originalPath,f.cardsRoot,f.searchRoot,f.focus,f.preferences);if(this.provenance)task.source.import=f.text===this.importedBase?this.provenance:{...this.provenance,locators:[],edited:true};if(this.engine.store.list().length>=100)throw Error('任务已达100个，请先在文件中整理旧任务');
  task.preparingSource=true;this.task=task;this.preview=null;await this.engine.store.prepareSource(task,()=>this.closed||this.cancelRequested);
 }
 private render(){
  if(this.closed)return;this.renderEpoch++;for(const c of this.previewComponents)c.unload();this.previewComponents=[];const el=this.contentEl,scrollTop=el.querySelector<HTMLElement>('.carddesk-task-scroll')?.scrollTop??el.scrollTop;for(const detail of Array.from(el.querySelectorAll<HTMLDetailsElement>('details[data-task-key]')))this.disclosures.set(detail.dataset.taskKey!,detail.open);try{el.empty();el.addClass('carddesk-task');this.footer=document.createElement('div');this.footer.className='carddesk-task-footer';
  const header=el.createDiv({cls:'carddesk-task-heading'});header.createEl('h2',{text:'整理材料为卡片'});
  if(this.task)this.button(header,'返回任务列表',async()=>{await this.engine.store.save(this.task!);this.task=null;this.preview=null;this.startStage='prepare';this.imported=null;this.provenance=undefined;this.form.text='';this.form.title='';this.form.originalPath='';});
  const stage=!this.task?(this.startStage==='prepare'?1:2):this.task.preparingSource?1:this.task.status!=='draft'||this.task.trial?.approval||(!this.task.trial&&this.task.generated.length)?3:2;const steps=el.createEl('ol',{cls:'carddesk-task-steps'});steps.setAttribute('aria-label','整理阶段');for(const [i,label] of ['准备材料','确认拆法','生成并阅读'].entries()){const item=steps.createEl('li',{text:(i+1)+' '+label});if(i+1===stage)item.setAttribute('aria-current','step');}el.createEl('p',{text:stage===1?(this.task?'材料尚未保存完成，继续保存后再确认拆法。':'选择一份材料，先核对可用内容。'):stage===2?'确定希望怎样理解这份材料，再试拆或直接生成。':'已保存的卡片可继续核对，确认后进入阅读。',cls:'carddesk-chat-muted'});
  if(this.working){const status=el.createDiv({cls:'carddesk-task-progress'});status.setAttribute('role','status');status.createEl('span',{text:'正在处理；以成功保存的进度为准。停止后可查看恢复建议，关闭后从最近任务继续。'});const stop=this.footer.createEl('button',{text:'停止当前操作'});stop.onclick=()=>{this.cancelRequested=true;this.operation.abort();if(this.task)this.engine.stop(this.task.id);if(this.imported)this.materials?.stop(this.imported.id);};}
  const error=this.error||this.task?.error;if(error||this.recovery){const status=el.createDiv({cls:'carddesk-task-recovery'});status.setAttribute('role','alert');status.createEl('strong',{text:this.cancelRequested?'已停止后续操作':this.task?.status==='complete'?'文件已保存，阅读尚未打开':'这一步尚未完成'});const info=this.recovery??{saved:'请以最近成功保存的任务或导入记录为准；当前结果可能尚未落盘。',next:'核对具体原因后继续当前步骤；重新打开任务本身不会调用模型。',cost:'本地保存、预览和关键词检索不调用模型；重新生成或识别可能再次计费。'};for(const [label,text] of [['保存状态',info.saved],['下一步',info.next],['用量说明',info.cost]])status.createEl('p',{text:label+'：'+text});if(error){status.createEl('p',{text:'当前问题：'+error.replace(/^Error:\s*/, '').slice(0,200)});if(diagnostics(this.app)){const exportButton=status.createEl('button',{text:'导出故障报告'});exportButton.onclick=()=>{exportButton.disabled=true;void exportDiagnostics(this.app).then(path=>new Notice('故障报告已导出：'+path)).catch(()=>new Notice('故障报告导出失败，请检查本地目录与磁盘；任务内容未改动。')).finally(()=>exportButton.disabled=false);};}const detail=status.createEl('details');detail.dataset.taskKey='recovery-error';detail.createEl('summary',{text:'查看具体原因'});detail.createEl('p',{text:error,cls:'carddesk-task-error'});}}

  if(!this.task){this.renderStart(el);return;}const t=this.task,frozen=t.status!=='draft';
  if(!frozen&&this.engine.providerChange(t)){el.createEl('p',{text:'AI 服务或模型已变化。确认后，后续材料与生成请求将发送给当前服务；已有样卡和结果保留。'});this.button(el,'确认后续使用当前 AI 服务',()=>this.engine.approveProvider(t));}
  el.createEl('h3',{text:t.title});el.createEl('p',{text:'已保存 '+t.cards.length+' 张卡片'+(frozen?' · 已写入 '+t.written.length+' / '+t.artifacts.length+' 个文件':''),cls:'carddesk-chat-muted'});const advanced=el.createEl('details');advanced.dataset.taskKey='task-advanced';advanced.createEl('summary',{text:'整理设置、来源与调用详情'});advanced.createEl('p',{text:'已完成 '+t.generated.length+' / '+t.plan.length+' 批'});
  if(t.ai){const history=advanced.createEl('details');history.createEl('summary',{text:'AI 调用记录 · '+t.ai.history.length+' 次'});for(const r of t.ai.history.slice(-10))history.createEl('p',{text:r.at+' · '+r.provider.model+' · '+({pending:'未确认完成，需手动核对/重试',complete:'请求完成',error:'请求失败或停止'})[r.status]});}
  this.renderTaskPreferences(advanced,t,frozen||(t.trial?!!t.trial.approval:!!t.generated.length)||!!t.preparingSource);
  const source=advanced.createEl('details');source.dataset.taskKey='source';source.createEl('summary',{text:'原文快照与处理范围'});source.createEl('p',{text:t.source.path+(t.source.originalPath?'（导入自 '+t.source.originalPath+'）':'（粘贴材料）')});source.createEl('p',{text:'快照创建后不改原文件；模型会接收所处理批次的原文。已有卡片目录：'+(t.searchRoot||'未指定，不扫描全库')});source.createEl('pre',{text:t.source.text.slice(0,12000)});if(t.source.text.length>12000)source.createEl('p',{text:'此处仅预览前12000字符，完整原文保存在上方快照路径；模型按完整批次处理，不截断来源。'});
  if(this.materials&&t.source.import){const path='Carddesk/imports/'+t.source.import.id+'.json';source.createEl('p',{text:'需要补充识别或调整原文件范围时，可返回材料准备；旧任务的快照和卡片保持，之后需另建任务并重新确认发送。',cls:'carddesk-chat-muted'});this.button(source,'继续提取或识别原文件（另建任务）',async()=>{await this.engine.store.save(t);await this.resumeEntry({id:path,kind:'import'});});}
  if(t.preparingSource){el.createEl('p',{text:'原文快照尚未完成保存，任务已保留；继续保存后再生成结构。'});this.button(el,'继续保存材料',()=>this.engine.store.prepareSource(t,()=>this.closed||this.cancelRequested),true);return;}
  if(taskPreferences(t).scope==='all'&&t.excludedUnits?.length){const details=el.createEl('details');details.dataset.taskKey='exclusion-review';const pending=pendingExclusions(t);details.open=pending.length>0;details.createEl('summary',{text:'材料取舍记录 · '+t.excludedUnits.length+' 个片段'+(pending.length?' · 待核对 '+pending.length:'')});details.createEl('p',{text:'仅可确定的纯页码自动过滤；模型建议的重复页眉页脚、实质内容、大纲细节或无法判断的片段，需要核对。原文快照保留。'});const units=taskSourceUnits(t),shown=(pending.length?pending:t.excludedUnits).slice(0,20);for(const x of shown){details.createEl('p',{text:'片段 '+x.unitId+' · '+(x.kind?{noise:'排版噪声',content:'实质内容',uncertain:'无法判断','outline-detail':'大纲细节'}[x.kind]:'未分类')+' · '+(x.approved?(pageNumberOnly(units.find(u=>u.id===x.unitId)?.text??'')?'确定页码，已过滤':'用户已确认'):'待核对')+'：'+x.reason});const item=details.createEl('details');item.createEl('summary',{text:'查看该片段原文'});item.createEl('pre',{text:units.find(u=>u.id===x.unitId)?.text??'来源不可用'});}if(pending.length&&!frozen&&!t.trial?.approval&&!t.generated.length){this.button(details,'已核对，确认略过本页 '+shown.length+' 个片段',()=>this.engine.approveExclusions(t,shown.map(x=>x.unitId)));this.button(details,'重新规划（保留原文，不调用模型）',()=>this.engine.configure(t,taskPreferences(t),t.focus));}if(!pending.length&&t.excludedUnits.length>20)details.createEl('p',{text:'此处展示前20条；完整取舍记录保存在任务文件中。'});}
  if(t.book){const b=t.book;el.createEl('p',{text:'正文每次最多'+(taskPreferences(t).granularity==='chapter'?1:3)+'张卡，关联每次最多4张主卡；规划、生成与关联分别调用模型，卡数上限不是费用预算。',cls:'carddesk-chat-muted'});el.createEl('p',{text:'目录线索 '+b.digests.length+'/'+b.chunks.length+' 批 · 全局目录 '+b.outline.length+' 章 · 细化计划 '+b.planned.length+'/'+b.chunks.length+' 批 · 最多 '+b.maxCards+' 张卡片'});if(b.planning)el.createEl('p',{text:'当前批次 '+b.planning.chunkId+'：主题骨架已保存，卡片清单 '+b.planning.slots.length+'/'+b.planning.sections.reduce((n,s)=>n+s.count,0)+' 张；每段最多4张，继续时补齐未完成段。'});if(b.outline.length){const outline=el.createEl('details');outline.dataset.taskKey='document-outline';outline.createEl('summary',{text:'全局目录（'+b.outline.length+'章）'});for(const chapter of b.outline){outline.createEl('strong',{text:chapter.title});outline.createEl('p',{text:chapter.question+' · 材料批次：'+chapter.chunkIds.join('、')});}}
   if(b.planned.length!==b.chunks.length){el.createEl('p',{text:'继续时复用已保存的目录线索、全局目录和批次计划，只处理缺失步骤；这些规划请求也会产生模型用量。'});this.button(el,b.digests.length||b.outline.length?'继续全局目录与批次规划':'生成全局目录与卡片计划',()=>this.engine.plan(t,this.progress),true,'model');if(t.trial?.previous)this.button(el,'恢复上一轮拆法与样卡（不调用模型）',async()=>{await this.engine.restorePrevious(t);this.optionsTaskId='';});return;}
  }
  if(pendingExclusions(t).length){el.createEl('p',{text:'下一步：点击底部“核对材料取舍”，查看原文和理由后确认；确认前不会试拆、生成或写入。'});const review=this.footer.createEl('button',{text:'核对材料取舍（'+pendingExclusions(t).length+'项待确认）',cls:'mod-cta'});review.dataset.reviewAction='true';review.disabled=this.working;review.onclick=()=>{if(this.working||this.closed)return;this.revealExclusions=true;this.render();};return;}
  if(t.book&&t.book.planned.length===t.book.chunks.length&&!t.plan.length){el.createEl('p',{text:'所有片段均已列入取舍记录，没有纳入的知识内容；不会生成空卡片包。请调整拆法重新规划或选择其他材料。'});this.button(el,'调整拆法并重新规划（不调用模型）',()=>this.engine.configure(t,taskPreferences(t),t.focus));return;}
  if(!t.plan.length){el.createEl('p',{text:'先生成知识结构；这一步将原文和整理重点发送给当前 AI 服务。'});this.button(el,'生成结构建议',()=>this.engine.plan(t,this.progress),true,'model');if(t.trial?.previous)this.button(el,'恢复上一轮拆法与样卡（不调用模型）',async()=>{await this.engine.restorePrevious(t);this.optionsTaskId='';});return;}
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
  if(!t.generated.length){const units=structure.createEl('details');units.dataset.taskKey='units';units.createEl('summary',{text:'核对片段编号（纳入与略过需覆盖原文，不能重复分配）'});for(const u of taskSourceUnits(t)){units.createEl('h4',{text:'片段 '+u.id+' · 第'+u.startLine+'～'+u.endLine+'行'});units.createEl('pre',{text:u.text});}}
  if(taskPreferences(t).scope==='focus'&&t.excludedUnits?.length){const omitted=el.createEl('details');omitted.dataset.taskKey='excluded';omitted.createEl('summary',{text:'未纳入的原文片段（'+t.excludedUnits.length+'段，请核对）'});for(const excluded of t.excludedUnits){const u=taskSourceUnits(t).find(u=>u.id===excluded.unitId)!;omitted.createEl('p',{text:'片段'+u.id+'：'+excluded.reason});omitted.createEl('pre',{text:u.text});}omitted.createEl('p',{text:'范围不合适时，调整指定问题或切回全文，再重新生成结构。'});}
  el.createEl('h3',{text:'2. 分批生成与编辑'});
  if(next&&!frozen)this.button(el,'确认结构并生成下一批：'+next.title+'（'+next.count+'张）',async()=>{await this.saveEdits(t);await this.engine.generate(t);this.preview=null;},true,'model');
  if(t.generated.length&&!next)el.createEl('p',{text:'全部批次已生成。可编辑或排除卡片，再检查关联。'});
  }
  for(const card of t.cards)this.renderCard(el,t,card,frozen);
  if(!t.cards.length||next)return;
  const relations=el.createEl('details');relations.dataset.taskKey='relations';relations.createEl('summary',{text:'关联已有卡片（可选）'+(t.candidates.length?' · '+t.candidates.length+' 个候选':'')});
  if(!frozen){const scope=this.field(relations,'已有卡片目录（留空不检索）',t.searchRoot,v=>this.edit(()=>t.searchRoot=v));scope.onchange=()=>{void this.run(()=>this.engine.store.save(t));};relations.createEl('p',{text:'关键词检索只在此目录本地执行。每张新卡最多展示3个候选；勾选后点击“检查候选关联”才会发送候选全文。每次最多8个候选对。',cls:'carddesk-chat-muted'});
   this.button(relations,'本地关键词检索',async()=>{await this.saveEdits(t);await this.engine.findCandidates(t);this.preview=null;});
   this.button(relations,'检查选中候选的关联（发送给当前 AI 服务）',async()=>{await this.saveEdits(t);await this.engine.inspectRelations(t);this.preview=null;},false,'model');
  }
  for(const warning of t.searchWarnings)relations.createEl('p',{text:warning,cls:'carddesk-chat-muted'});
  for(const c of t.candidates){const row=relations.createDiv({cls:'carddesk-task-candidate'});row.createEl('strong',{text:(t.cards.find(card=>card.id===c.cardId)?.title??c.cardId)+' ↔ '+c.path});
   const selection=row.createEl('label');const check=selection.createEl('input',{type:'checkbox'});check.checked=c.selected;check.disabled=this.working||frozen;selection.appendText('选择正文进行关联检查');check.onchange=()=>{if(check.checked&&t.candidates.filter(c=>c.selected).length>=8){check.checked=false;new Notice('每次最多8个候选对');return;}c.selected=check.checked;void this.run(()=>this.engine.store.save(t));};
   const body=row.createEl('details');body.dataset.taskKey='candidate:'+c.cardId+':'+c.path;body.createEl('summary',{text:'查看候选全文（关键词得分 '+c.score+'）'});body.createEl('pre',{text:c.body});
   if(c.kind){const names={extends:'补充解释',prerequisite:'前提',example:'例子',duplicate:'内容重复',none:'无明确关系'};row.createEl('p',{text:names[c.kind]+'：'+c.reason});
    if(c.kind==='duplicate'&&!frozen)this.button(row,'复用这张已有卡（不新建重复卡）',async()=>{const card=t.cards.find(card=>card.id===c.cardId)!;card.mode='reuse';card.reusePath=c.path;this.preview=null;await this.engine.store.save(t);});
    else if(c.kind!=='none'&&c.kind!=='duplicate'){const label=row.createEl('label'),approval=label.createEl('input',{type:'checkbox'});approval.checked=!!c.approved;approval.disabled=this.working||frozen;label.appendText('采用此关联：'+c.linkText);approval.onchange=()=>{c.approved=approval.checked;this.preview=null;void this.run(()=>this.engine.store.save(t));};}
   }
  }
  if(next)return;
  el.createEl('h3',{text:'确认保存'});
  if(t.status==='complete'){el.createEl('p',{text:'任务已完成，入口和卡片文件已保存。'});this.button(el,'打开渐进阅读入口',()=>this.openTaskReading(t),true);return;}
  if(!frozen&&!this.preview)this.button(el,'预览并确认保存',async()=>{await this.engine.store.save(t);this.preview=await this.engine.validate(t);},true);
  if(this.preview||frozen){
   const checks=el.createEl('details');checks.createEl('summary',{text:'校验建议与文件详情'});if(this.preview)for(const issue of this.preview.issues)(issue.level==='error'?el:checks).createEl('p',{text:(issue.level==='error'?'错误':'提示')+' · '+issue.path+'：'+issue.message,cls:issue.level==='error'?'carddesk-task-error':'carddesk-chat-muted'});
   try{const artifacts=t.artifacts.length?t.artifacts:buildTask(t).artifacts.map(a=>a.path.endsWith('.md')?{...a,text:displayMarkdown(a.text)}:a);el.createEl('p',{text:'将创建 '+artifacts.length+' 个文件。仅写新卡、入口及清单，不改写已有卡和原文件。原文快照与任务记录此前已保存。'});
    for(const a of artifacts){const detail=checks.createEl('details');detail.dataset.taskKey='artifact:'+a.path;detail.createEl('summary',{text:a.path+(t.written.includes(a.path)?'（已写入）':'')});detail.createEl('pre',{text:a.text});}
    if(!this.preview?.issues.some(i=>i.level==='error'))this.button(el,frozen?'确认继续写入并阅读':'确认保存并开始阅读',async()=>{await this.engine.publish(t);this.preview=null;await this.openTaskReading(t);},true,'write');
   }catch(e){el.createEl('p',{text:String(e),cls:'carddesk-task-error'});}
  }
  }finally{const scroll=document.createElement('div');scroll.className='carddesk-task-scroll';while(el.firstChild)scroll.append(el.firstChild);el.append(scroll);if(this.footer.childElementCount)el.append(this.footer);for(const detail of Array.from(el.querySelectorAll<HTMLDetailsElement>('details[data-task-key]')))if(this.disclosures.has(detail.dataset.taskKey!))detail.open=this.disclosures.get(detail.dataset.taskKey!)!;scroll.scrollTop=scrollTop;if(this.revealExclusions){this.revealExclusions=false;const review=el.querySelector<HTMLDetailsElement>('[data-task-key="exclusion-review"]');if(review){review.open=true;this.disclosures.set('exclusion-review',true);review.scrollIntoView?.({block:'start'});review.querySelector<HTMLElement>('summary')?.focus({preventScroll:true});}}}
 }
 private renderCard(el:HTMLElement,t:CardTask,c:TaskCard,frozen:boolean){
  const row=el.createEl('details',{cls:'carddesk-task-card'});row.dataset.taskKey='card:'+c.id;row.createEl('summary',{text:c.id+' · '+c.title+(c.mode==='skip'?'（已排除）':c.mode==='reuse'?'（复用已有卡）':'')});
  const include=row.createEl('label'),check=include.createEl('input',{type:'checkbox'});check.checked=c.mode!=='skip';check.disabled=this.working||frozen;include.appendText('保留在阅读入口');check.onchange=()=>{c.mode=check.checked?'create':'skip';delete c.reusePath;this.preview=null;void this.run(()=>this.engine.store.save(t));};
  if(c.mode==='reuse')row.createEl('p',{text:'复用：'+c.reusePath+'。取消再勾选“保留”可恢复新建。'});
  if(c.quotes?.length){row.createEl('p',{text:'原文摘录（只读，来自本任务快照）'});for(const range of c.quotes){row.createEl('small',{text:'快照第'+range.startLine+'～'+range.endLine+'行'});row.createEl('pre',{text:quoteText(t.source.text,range)});}}
  const title=this.field(row,'卡片标题 '+c.id,c.title,v=>this.edit(()=>c.title=v),0,frozen),body=this.field(row,(taskPreferences(t).mode==='excerpt'?'摘录说明（可空） ':'卡片正文 ')+c.id,c.body,v=>this.edit(()=>c.body=v),8,frozen);
  for(const input of [title,body])input.onchange=()=>{void this.run(()=>this.engine.store.save(t));};row.createEl('small',{text:'来源：'+c.unitIds.map(id=>{const u=taskSourceUnits(t).find(u=>u.id===id)!;return '片段'+id+' 第'+u.startLine+'～'+u.endLine+'行';}).join('；')});
  for(const link of c.links){const label=row.createEl('label'),check=label.createEl('input',{type:'checkbox'});check.checked=link.approved;check.disabled=this.working||frozen;label.appendText(link.text+' → '+(t.cards.find(other=>other.id===link.targetId)?.title??link.targetId)+'（'+link.reason+'）');check.onchange=()=>{link.approved=check.checked;this.preview=null;void this.run(()=>this.engine.store.save(t));};}
 }
 private samplePreview(host:HTMLElement,t:CardTask,c:TaskCard,editable:boolean){
  const detail=host.createEl('details',{cls:'carddesk-sample-card'});detail.dataset.taskKey='sample:'+c.id;detail.open=!t.trial?.approval;detail.createEl('summary',{text:c.title+' · '+c.id});
  const preview=detail.createDiv({cls:'markdown-rendered carddesk-sample-body'});const component=new Component();component.load();this.previewComponents.push(component);const epoch=this.renderEpoch;
  void MarkdownRenderer.render(this.app,displayMarkdown(taskCardBody(t.source.text,c)),preview,t.source.path,component).catch(()=>{if(!this.closed&&epoch===this.renderEpoch)preview.setText(taskCardBody(t.source.text,c));});
  const source=detail.createEl('details');source.createEl('summary',{text:'来源与核对'});for(const unit of taskSourceUnits(t).filter(u=>c.unitIds.includes(u.id))){source.createEl('small',{text:'快照第'+unit.startLine+'～'+unit.endLine+'行'});source.createEl('pre',{text:unit.text});}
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
  if(taskPreferences(t).scope==='focus'&&t.excludedUnits?.length){const omitted=el.createEl('details');omitted.dataset.taskKey='trial-excluded';omitted.createEl('summary',{text:'未纳入的原文片段（'+t.excludedUnits.length+'段，请核对）'});for(const x of t.excludedUnits){omitted.createEl('p',{text:'片段'+x.unitId+'：'+x.reason});omitted.createEl('pre',{text:taskSourceUnits(t).find(u=>u.id===x.unitId)!.text});}}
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
   this.button(actions,t.cards.length?'继续试拆／按新选择试拆':'先试拆样卡（推荐）',chooseAndSample,!sampleReady,'model');
   if(!t.cards.length)this.button(this.footer,'不试拆，直接生成全部 '+f.slots.length+' 张',async()=>{await this.saveEdits(t);await this.engine.generateAll(t,'direct',this.progress);},false,'model');
   else if(sampleReady)this.button(actions,'按这个标准生成剩余 '+(f.slots.length-t.cards.length)+' 张',async()=>{if(this.sampleSelection.size!==f.sampleIds.length||f.sampleIds.some(id=>!this.sampleSelection.has(id)))throw Error('试拆对象已调整，请先按新选择试拆');await this.saveEdits(t);await this.engine.generateAll(t,'sample',this.progress);},true,'model');
   if(!t.cards.length){structure.before(guidance);structure.before(actions);}
   if(f.slots.length===t.cards.length&&sampleReady){const confirm=this.footer.lastElementChild;if(confirm?.tagName==='BUTTON')confirm.textContent='确认样卡并建议卡片关联';}
   if(t.cards.length){
    const feedback=el.createDiv({cls:'carddesk-trial-feedback'});feedback.createEl('h3',{text:'调整拆法'});const choices=feedback.createDiv({cls:'carddesk-task-actions'});
    const labels:Record<TrialAdjustment,string>={finer:'拆得更细',original:'多保留原文',concise:'减少解释',custom:'仅补充要求'};
    for(const adjustment of ['finer','original','concise'] as TrialAdjustment[]){const b=this.button(choices,labels[adjustment],async()=>{});b.setAttribute('aria-pressed',String(this.trialAdjustment===adjustment));b.onclick=()=>{if(this.working)return;this.trialAdjustment=this.trialAdjustment===adjustment?'custom':adjustment;this.render();};}
    const messages:Record<TrialAdjustment,string>={finer:'将按更具体的问题重新规划，预计卡数可能增加；不会拆散必要论证。',original:'将切换为原文摘录：程序直接取快照原文，说明另列；已有样卡会重新试拆。',concise:'将减少铺垫、类比和重复说明，保留结论、前提及边界；不自动切换为大纲。',custom:'补充要求会用于重新规划及后续生成；尚未调用模型。'};
    feedback.createEl('p',{text:messages[this.trialAdjustment]});const note=this.field(feedback,'补充要求（最多900字符）',this.trialNote,v=>this.trialNote=v,3);note.maxLength=900;
    this.button(feedback,'按调整重新试拆',async()=>{await this.saveEdits(t);await this.engine.refineTrial(t,this.trialAdjustment,this.trialNote,this.progress);this.optionsTaskId='';this.preview=null;},false,'model');
   }
   if(f.previous)this.button(el,'恢复上一轮拆法与样卡（不调用模型）',async()=>{await this.engine.restorePrevious(t);this.optionsTaskId='';this.preview=null;});
   return true;
  }
  el.createEl('p',{text:f.approval?.route==='sample'?'已确认的样卡会直接保留，后续仅生成缺失卡片；样卡只示范表达方式，各卡事实仍依据各自原文。':'已跳过试拆，按确认时的结构和设置生成。',cls:'carddesk-chat-muted'});
  if(t.cards.length<f.slots.length){
   for(const c of t.cards)this.samplePreview(el,t,c,false);
   this.button(el,'继续生成剩余 '+(f.slots.length-t.cards.length)+' 张',()=>this.engine.generateAll(t,'resume',this.progress),true,'model');return true;
  }
  if(f.relations==='pending'){
   el.createEl('p',{text:'全部卡片正文已保存，内部关联建议尚未完成。重试只处理关联，不重做卡片。'});
   this.button(el,'重试卡片关联建议',()=>this.engine.generateAll(t,'resume',this.progress),true,'model');this.button(el,'跳过内部关联建议，继续核对',()=>this.engine.skipInternalRelations(t));return true;
  }
  if(f.relations==='skipped')el.createEl('p',{text:'本任务已明确跳过内部关联建议；阅读入口仍链接到全部保留卡片。'});
  el.createEl('h3',{text:'卡片草稿与关联核对'});return false;
 }
 private async recentEntries(){
  const entries:{id:string;name:string;time:number;kind:'task'|'import'}[]=[],used=new Set<string>();
  for(const file of this.engine.store.list()){try{const t=JSON.parse(await this.app.vault.read(file));if(t.source?.import?.id)used.add(t.source.import.id);entries.push({id:file.path,name:String(t.title??file.basename).slice(0,120)+' · '+(t.preparingSource?'待保存材料':t.status==='complete'?'已完成':t.status==='writing'?'待继续保存':t.cards?.length?'已保存 '+t.cards.length+' 张':'待确认拆法'),time:file.stat.mtime,kind:'task'});}catch{entries.push({id:file.path,name:file.basename+' · 记录需核对',time:file.stat.mtime,kind:'task'});}}
  for(const file of this.materials?.list()??[]){try{const r=JSON.parse(await this.app.vault.read(file));if(!used.has(r.id))entries.push({id:file.path,name:String(r.name).slice(0,120)+' · '+(r.pages?.some((p:{method:string})=>p.method==='vision')?'已识别，待拆卡':'待提取或识别'),time:file.stat.mtime,kind:'import'});}catch{entries.push({id:file.path,name:file.basename+' · 导入记录需核对',time:file.stat.mtime,kind:'import'});}}
  return entries.sort((a,b)=>b.time-a.time);
 }
 private async resumeEntry(entry:{id:string;kind:'task'|'import'}){
  this.assertActive();const id=entry.id.split('/').pop()!.replace(/\.json$/,'');
  if(entry.kind==='task'){
   if(this.engine.busy(id))throw Error('任务正在停止，请稍后再打开');const task=await this.engine.store.load(entry.id);this.assertActive();this.task=task;this.preview=null;if(task.error||task.preparingSource||task.status==='writing'||task.status==='draft'&&task.ai?.history.at(-1)?.status==='pending')await this.recoveryInfo();
  }else{
   if(this.materials!.busy(id))throw Error('识别正在停止，请稍后再打开');const imported=await this.materials!.load(entry.id);this.assertActive();
   this.task=null;this.preview=null;this.setImported(imported);this.pasteMode=false;
   if(imported.pages.length===imported.to-imported.from+1&&imported.pages.every(p=>p.method!=='empty'&&p.text.trim()))this.adopt();
  }
  this.top();
 }
 private renderRecent(el:HTMLElement){
  const host=el.createDiv({cls:'carddesk-task-recent'}),epoch=this.renderEpoch;host.createEl('h3',{text:'最近任务'});
  void this.recentEntries().then(entries=>{if(this.closed||epoch!==this.renderEpoch)return;if(!entries.length){host.createEl('p',{text:'还没有任务，先选择一份材料。',cls:'carddesk-chat-muted'});return;}
   for(const entry of entries.slice(0,4)){const row=host.createDiv({cls:'carddesk-task-recent-row'});row.createEl('span',{text:entry.name});this.button(row,'继续',()=>this.resumeEntry(entry));}
   if(entries.length>4)this.button(host,'查看全部任务',async()=>{new Choose(this.app,entries.map(e=>({id:e.id,name:e.name})),id=>{const entry=entries.find(e=>e.id===id)!;void this.run(()=>this.resumeEntry(entry));},'搜索任务或导入记录').open();});
  }).catch(()=>{if(!this.closed&&epoch===this.renderEpoch)host.createEl('p',{text:'无法读取最近任务，请重新打开窗口。',cls:'carddesk-task-error'});});
 }
 private top(){const scroll=this.contentEl.querySelector<HTMLElement>('.carddesk-task-scroll');if(scroll)scroll.scrollTop=0;}
 private readyMaterial(){
  if(!this.form.text.trim())throw Error('请先选择材料或粘贴文字；扫描页与图片需确认识别');
  if(this.imported){if(this.imported.pages.length!==this.imported.to-this.imported.from+1)throw Error('本地提取未完成，请继续提取');if(!this.allowMissing&&this.imported.pages.some(p=>!p.text.trim()))throw Error('存在未识别或空白页，请先识别，或明确勾选略过这些页');}
  sourceUnits(this.form.text,this.imported?.processing==='document');if(!this.form.title.trim())this.form.title=this.form.text.split('\n').find(line=>line.trim())!.replace(/^#+\s*/, '').slice(0,80);this.startStage='method';this.top();
 }
 private renderStart(el:HTMLElement){
  if(this.startStage==='method'){
   el.createEl('h3',{text:this.form.title||'粘贴的材料'});el.createEl('p',{text:'选择整理目标'});
   const presets=el.createDiv({cls:'carddesk-task-presets'});
   for(const [mode,title,note] of [['explain','理解内容','解释概念，保留必要例子和论证'],['excerpt','保留原文','直接摘录原文，减少改写'],['outline','只看大纲','先建立结构与阅读入口']] as const){const b=this.button(presets,title,async()=>{this.form.preferences.mode=mode;});b.setAttribute('aria-pressed',String(this.form.preferences.mode===mode));b.createEl('small',{text:note});}
   if(this.imported?.processing==='document')this.field(el,'卡片总量上限（1～300）',String(this.form.maxCards),v=>this.form.maxCards=Number(v));
   this.select(el,'拆分颗粒度',this.form.preferences.granularity,{chapter:'粗略',topic:'适中',concept:'细致'},v=>this.form.preferences.granularity=v as TaskPreferences['granularity']);
   this.field(el,this.form.preferences.scope==='focus'?'指定问题（必填）':'整理重点（可选）',this.form.focus,v=>this.form.focus=v,2);
   const custom=el.createEl('details');custom.dataset.taskKey='new-preferences';custom.createEl('summary',{text:'自定义拆法与保存位置'});this.renderPreferences(custom,this.form.preferences);
   this.field(custom,'新卡根目录',this.form.cardsRoot,v=>this.form.cardsRoot=v);this.field(custom,'已有卡片目录（可选，关键词搜索范围）',this.form.searchRoot,v=>this.form.searchRoot=v);
   el.createEl('p',{text:this.imported?.processing==='document'?'确认后将按批次发送整份材料文字，先提炼目录线索、规划全局目录，再细化与生成卡片；每个模型请求会产生用量，可停止恢复。扫描识别需另行确认，最终文件仍需预览和确认保存。':'下一步将材料文字与整理要求发送给设置中的 AI 服务，会产生模型用量。先保存原文快照和任务；生成卡片后仍需预览并确认写入。',cls:'carddesk-chat-muted'});
   this.button(this.footer,'上一步',async()=>{this.startStage='prepare';this.top();});
   this.button(el,'确认发送并生成结构',async()=>{await this.create();if(this.closed||this.cancelRequested)throw Error('已停止');await this.engine.plan(this.task!,this.progress);},true,'model');return;
  }
  const actions=el.createDiv({cls:'carddesk-task-actions'});
  if(this.materials){const label=actions.createEl('label',{cls:'carddesk-task-file'});label.appendText('导入文件');const chooser=label.createEl('input',{type:'file'});chooser.accept=MATERIAL_EXTENSIONS.map(e=>'.'+e).join(',');chooser.setAttribute('aria-label','导入文件');chooser.disabled=this.working;chooser.onchange=()=>{const file=chooser.files?.[0];if(file)void this.run(()=>this.importExternal(file));};}
  this.button(actions,'选择库内笔记',async()=>{new Choose(this.app,this.app.vault.getFiles().filter(f=>supportedMaterial(f.extension)).map(f=>({id:f.path,name:f.path})),path=>{void this.run(async()=>{const f=this.app.vault.getAbstractFileByPath(path);if(f instanceof TFile)await this.importFile(f);});},'选择材料').open();});
  this.button(actions,'粘贴文字',async()=>{this.pasteMode=true;this.imported=null;this.provenance=undefined;this.form.text='';this.form.title='';this.form.originalPath='';});
  this.renderImport(el);
  if(this.pasteMode||this.form.text||this.imported){
   const material=el.createDiv({cls:'carddesk-task-material'});material.createEl('strong',{text:this.imported?.name||this.form.originalPath||'粘贴的材料'});
   this.button(material,'移除材料',async()=>{this.imported=null;this.provenance=undefined;this.form.text='';this.form.title='';this.form.originalPath='';this.pasteMode=false;});
   this.field(el,'任务标题',this.form.title,v=>this.form.title=v);
   const preview=el.createEl('details');preview.dataset.taskKey='material-text';preview.open=this.pasteMode;preview.createEl('summary',{text:this.pasteMode?'输入材料文字':'查看与校对文字（'+this.form.text.length+'字符）'});
   this.field(preview,this.imported?.processing==='document'?'材料文字（最多1000000字符）':'材料文字（最多30000字符）',this.form.text,v=>{this.form.text=v;},8);
   this.button(el,'下一步：确认拆法',async()=>{this.readyMaterial();},true);
  }
  this.renderRecent(el);
 }
 onClose(){this.closed=true;this.renderEpoch++;for(const c of this.previewComponents)c.unload();this.previewComponents=[];this.cancelRequested=true;this.operation.abort();if(this.imported)this.materials?.stop(this.imported.id);if(this.task){if(this.engine.busy(this.task.id))this.engine.stop(this.task.id);else if(!this.working)void this.engine.store.save(this.task).catch(e=>new Notice('任务保存失败：'+String(e)+'。未保存修改可能仅在内存中；请检查存储与冲突，从最近任务核对。重新打开不调用模型。',10000));}this.contentEl.empty();this.ended();}
}
