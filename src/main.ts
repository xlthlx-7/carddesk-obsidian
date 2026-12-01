import {DoclingComponents} from './docling-components';
import {ComponentsModal} from './component-modal';
import {installDiagnostics,exportDiagnostics} from './diagnostics';
import {VaultInstallerModal} from './vault-installer-modal';
import {ReadingRecordsModal} from './reading-records';
import {EditDraft} from './edit-drafts';
import {legacyMetadata, splitFrontmatter} from './card-metadata';
import {MaterialImports} from './material-import';
import {supportedMaterial} from './material-types';
import {CardTaskStore} from './card-task-store';
import {DocumentTaskEngine as CardTaskEngine} from './document-task-engine';
import {CardTaskModal} from './card-task-modal';
import {previewMetadataMigration} from './metadata-migration';
import {ChatView, CHAT_VIEW_TYPE} from './chat-view';
import {ProviderAgent} from './api-agent';
import {AgentSecrets} from './agent-secrets';
import {AgentState, defaultAgentState, validateAgentState} from './chat-model';
import {ChatSettingsTab} from './chat-settings';
import {MarkdownView, Modal, Notice, Plugin, TFile} from 'obsidian';
import {ReadingView, VIEW_TYPE} from './reading-view';
import {InstructionModal, selectPackage} from './agent-tools';
import {PathStore, Snapshot} from './path-store';
import {ask, Choose} from './path-dialogs';

export default class CarddeskPlugin extends Plugin {
 private store!:PathStore;
 private agent!:AgentState;
 private tasks!:CardTaskEngine;
 private materials!:MaterialImports;private components!:DoclingComponents;
 private secrets!:AgentSecrets;
 async onload():Promise<void>{
  this.store=new PathStore(data=>this.saveData(data),error=>new Notice('接页保存失败（原数据未主动覆盖）：'+String(error)));
  try{this.store.load(await this.loadData());}catch(error){this.store.blocked=true;new Notice('接页无法读取保存数据：'+String(error));}
  this.agent=validateAgentState(this.store.data.agent??defaultAgentState());
  const persist=()=>this.store.setAgent(this.agent);
  this.secrets=new AgentSecrets(this.app);const diagnostic=await installDiagnostics(this.app,(this.manifest.dir??this.app.vault.configDir+'/plugins/carddesk')+'/diagnostics.json',()=>new Notice('接页诊断日志无法保存或读取；业务进度独立保存，故障报告会注明日志不完整。'));const modelAgent=new ProviderAgent(this.secrets,undefined,undefined,diagnostic);
  this.registerView(CHAT_VIEW_TYPE,leaf=>new ChatView(leaf,()=>this.agent,persist,modelAgent));
  const openChat=async(primary='',choices:string[]=[])=>{
   let leaf=this.app.workspace.getLeavesOfType(CHAT_VIEW_TYPE)[0];
   if(!leaf){leaf=this.app.workspace.getRightLeaf(false)!;if(!leaf)throw Error('无法打开聊天侧栏');await leaf.setViewState({type:CHAT_VIEW_TYPE,active:true});}
   if(primary&&(leaf.view instanceof ChatView))await leaf.view.setContext(primary,choices);
   await this.app.workspace.revealLeaf(leaf);
  };
  const advanced=()=>this.store.data.advancedCommands===true;
  const currentFile=()=>{const reading=this.app.workspace.getActiveViewOfType(ReadingView)?.snapshot();const path=reading?.nodes.find(n=>n.nodeId===reading.activeNodeId)?.filePath;const f=path?this.app.vault.getAbstractFileByPath(path):this.app.workspace.getActiveFile();return f instanceof TFile?f:null;};
  this.addCommand({id:'open-agent-chat',name:'打开 Agent 聊天（快捷）',checkCallback:checking=>{if(!advanced())return false;if(!checking)void openChat().catch(e=>new Notice(String(e)));return true;}});
  this.addCommand({id:'ask-agent-current-card',name:'讨论当前卡片',callback:()=>{void (async()=>{
   const snapshot=this.app.workspace.getActiveViewOfType(ReadingView)?.snapshot();const file=currentFile();
   if(file?.extension==='md'){await openChat(file.path,snapshot?.nodes.map(n=>n.filePath)??[file.path]);return;}
   await openChat();new Choose(this.app,this.app.vault.getMarkdownFiles().map(f=>({id:f.path,name:f.path})),path=>{void openChat(path,[path]).catch(e=>new Notice(String(e)));},'选择要讨论的卡片').open();
  })().catch(e=>new Notice(String(e)));}});
  this.registerView(VIEW_TYPE,leaf=>{
   const view:ReadingView=new ReadingView(leaf,s=>{
    this.app.workspace.requestSaveLayout();
    if(this.app.workspace.getActiveViewOfType(ReadingView)===view)this.store.update(s);
   },{discuss:(file,choices)=>openChat(file.path,choices),persistDraft:d=>this.store.setDraft(d),discardDraft:id=>this.store.deleteDraft(id),drafts:()=>this.store.data.drafts??[],restoreDraft:(id,draft)=>recoverDraft(draft,view,id),relink:id=>chooseRelink(view,id)});return view;
  });
  const safe=(work:()=>Promise<unknown>)=>{void work().catch(error=>new Notice('接页：'+String(error)));};
  this.tasks=new CardTaskEngine(this.app,new CardTaskStore(this.app),modelAgent,()=>this.agent.settings);
  this.components=new DoclingComponents(undefined,()=>({proxyMode:this.agent.settings.api?.proxyMode,proxyUrl:this.agent.settings.api?.proxyUrl}));
  this.materials=new MaterialImports(this.app,modelAgent,()=>this.agent.settings);
  let taskModal:CardTaskModal|null=null;
  const openTasks=(file?:TFile,entry:'standard'|'book'='standard')=>{if(taskModal){new Notice('知识整理窗口已打开，请先完成或关闭当前窗口');return;}taskModal=new CardTaskModal(this.app,this.tasks,async f=>{const existing=this.app.workspace.getLeavesOfType(VIEW_TYPE).find(leaf=>{if(!(leaf.view instanceof ReadingView))return false;const s=leaf.view.snapshot();return s?.nodes.find(n=>n.nodeId===s.rootNodeId)?.filePath===f.path;});if(existing)await this.app.workspace.revealLeaf(existing);else await (await this.newView()).openRoot(f);},()=>{taskModal=null;},file,this.materials,this.components,entry);taskModal.open();};
  const organize=()=>openTasks();
  this.addCommand({id:'open-book-card-tasks',name:'书籍 / 长文档拆卡',callback:()=>openTasks(undefined,'book')});
  this.addCommand({id:'open-card-tasks',name:'整理材料为卡片',callback:organize});
  this.addCommand({id:'split-current-note',name:'整理当前材料（快捷）',checkCallback:checking=>{const file=currentFile();if(!advanced()||!file||!supportedMaterial(file.extension))return false;if(!checking)openTasks(file);return true;}});
  this.registerEvent(this.app.workspace.on('file-menu',(menu,file)=>{if(file instanceof TFile&&supportedMaterial(file.extension))menu.addItem(item=>item.setTitle('拆成知识卡片').setIcon('layers').onClick(()=>openTasks(file)));}));

  this.addCommand({id:'open-progressive-reading',name:'渐进阅读当前笔记',checkCallback:checking=>{
   const file=this.app.workspace.getActiveViewOfType(MarkdownView)?.file;if(!file)return false;
   if(!checking)safe(async()=>{const view=await this.newView();await view.openRoot(file);});return true;
  }});
  this.addCommand({id:'continue-reading',name:'继续上次阅读',callback:()=>safe(async()=>{
   const s=this.store.data.lastSession;if(!s)throw new Error('还没有自动保存的阅读进度');await this.openSnapshot(s);
  })});
  this.addCommand({id:'save-reading-path',name:'保存当前阅读路径',checkCallback:checking=>{
   const view=this.app.workspace.getActiveViewOfType(ReadingView);if(!advanced()||!view?.snapshot())return false;
   if(!checking)safe(async()=>{
    const snapshot=view.snapshot()!;const name=await ask(this.app,'保存阅读路径名称',snapshot.name);if(!name)return;
    const old=this.store.data.paths.find(p=>p.name===name);
    if(old && await ask(this.app,'输入“覆盖”确认替换同名路径')!=='覆盖')return;
    await this.store.save({...snapshot,name,id:old?.id??crypto.randomUUID()});new Notice('阅读路径已保存');
   });return true;
  }});
  this.addCommand({id:'restore-reading-path',name:'阅读记录',callback:()=>{new ReadingRecordsModal(this.app,this.store,this.app.workspace.getActiveViewOfType(ReadingView)?.snapshot()??null,s=>this.openSnapshot(s)).open();}});
  this.addCommand({id:'delete-reading-path',name:'删除阅读路径（快捷）',checkCallback:checking=>{if(!advanced()||!this.store.data.paths.length)return false;if(!checking)new Choose(this.app,this.store.data.paths,id=>safe(async()=>{
   if(await ask(this.app,'输入“删除”确认删除此阅读快照（不删除笔记）')==='删除'){await this.store.delete(id);new Notice('阅读快照已删除');}
  })).open();return true;}});
  const chooseRelink=(view:ReadingView,id:string)=>{new Choose(this.app,this.app.vault.getMarkdownFiles().map(f=>({id:f.path,name:f.path})),path=>safe(async()=>{const f=this.app.vault.getAbstractFileByPath(path);if(f instanceof TFile)await view.relink(id,f);}), '选择要关联的卡片').open();};
  this.addCommand({id:'relink-missing-card',name:'重新关联缺失卡片',checkCallback:checking=>{
   const view=this.app.workspace.getActiveViewOfType(ReadingView);const missing=view?.missingPaths();if(!missing?.length)return false;
   if(!checking)new Choose(this.app,missing,id=>{
    chooseRelink(view!,id);
   }).open();return true;
  }});
  const recoverDraft=async(draft:EditDraft,target?:ReadingView,nodeId?:string)=>{
   for(const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE))if(leaf.view instanceof ReadingView&&leaf.view.focusEdit(draft.id)){await this.app.workspace.revealLeaf(leaf);return;}
   if(target&&nodeId){await target.restoreDraftAt(nodeId,draft);return;}
   const file=this.app.vault.getAbstractFileByPath(draft.path);
   if(!(file instanceof TFile)){
    const modal=new Modal(this.app);modal.onOpen=()=>{modal.contentEl.createEl('h3',{text:'原卡不存在，草稿保留'});modal.contentEl.createEl('p',{text:draft.path+'：复制草稿后可手动另存为新笔记。'});const text=modal.contentEl.createEl('textarea');text.value=draft.text;text.readOnly=true;text.rows=16;text.style.width='100%';};modal.open();return;
   }
   const view=await this.newView();await view.openRoot(file);await view.restoreEdit(draft);
  };
  const restoreDrafts=()=>{const drafts=this.store.data.drafts??[];if(!drafts.length){new Notice('没有未保存的编辑草稿');return;}new Choose(this.app,drafts.map(d=>({id:d.id,name:d.path+' · '+d.id.slice(0,8)})),id=>safe(async()=>{const draft=this.store.data.drafts?.find(d=>d.id===id);if(draft)await recoverDraft(draft);}), '选择要恢复的编辑草稿').open();};
  this.addCommand({id:'restore-card-edit',name:'恢复未保存的卡片编辑',checkCallback:checking=>{if(!this.store.data.drafts?.length)return false;if(!checking)restoreDrafts();return true;}});
  const migrationFiles=new Map<string,boolean>();
  const inspectCurrent=()=>{const file=currentFile();if(!file||file.extension!=='md'||file.stat.size>1024*1024)return;safe(async()=>{const text=await this.app.vault.cachedRead(file);migrationFiles.set(file.path,!!legacyMetadata(splitFrontmatter(text).body));});};
  const migrateCurrent=()=>{const file=currentFile();if(!file||file.extension!=='md'){new Notice('请先打开需要整理属性的旧卡片');return;}safe(()=>previewMetadataMigration(this.app,file));};
  this.addCommand({id:'migrate-card-metadata',name:'整理旧卡片属性（预览）',checkCallback:checking=>{const file=currentFile();if(!advanced()||!file||!migrationFiles.get(file.path))return false;if(!checking)migrateCurrent();return true;}});
  const exportInstructions=()=>new InstructionModal(this.app).open();
  const checkPackage=()=>{void selectPackage(this.app,async path=>{const file=this.app.vault.getAbstractFileByPath(path);if(!(file instanceof TFile))throw Error('入口不存在');await (await this.newView()).openRoot(file);});};
  this.addCommand({id:'export-agent-instructions',name:'导出 Agent 说明',checkCallback:checking=>{if(!advanced())return false;if(!checking)exportInstructions();return true;}});
  this.addCommand({id:'check-agent-package',name:'检查 Agent 卡片包',checkCallback:checking=>{if(!advanced())return false;if(!checking)checkPackage();return true;}});
  let installerModal:VaultInstallerModal|null=null;
  const openInstaller=()=>{if(installerModal){new Notice('多库安装窗口已打开');return;}installerModal=new VaultInstallerModal(this.app,this.manifest.dir,()=>{installerModal=null;});installerModal.open();};
  this.addSettingTab(new ChatSettingsTab(this.app,this,()=>this.agent.settings,async settings=>{const previous=this.agent.settings;this.agent.settings=settings;try{await persist();}catch(e){this.agent.settings=previous;throw e;}},{diagnostics:()=>safe(async()=>{const path=await exportDiagnostics(this.app);new Notice('故障报告已导出：'+path);}),installer:openInstaller,enabled:advanced,saveEnabled:v=>this.store.setAdvancedCommands(v),tools:[
   {name:'本地文档解析组件',description:'查看多个Vault共用的Docling组件状态，按需下载、停止或重试；不读取材料。',run:()=>new ComponentsModal(this.app,this.components).open()},
   {name:'导出 Agent 说明',description:'供外部 Codex / Claude Code 等工具拆卡使用。插件内整理不需要导出。',run:exportInstructions},
   {name:'检查 Agent 卡片包',description:'校验外部 Agent 生成的文件包，检查后再打开阅读入口。',run:checkPackage},
   {name:'整理旧卡片属性',description:'先打开旧卡；预览把 Sources / Raw / Updated 移入顶部属性，确认后备份并转换。',run:migrateCurrent},
   {name:'恢复编辑草稿',description:'找回尚未保存的内容；原卡缺失时也可以复制草稿。',run:restoreDrafts}
  ]},{secrets:this.secrets,agent:modelAgent}));
  this.app.workspace.onLayoutReady(inspectCurrent);
  this.registerEvent(this.app.workspace.on('active-leaf-change',inspectCurrent));
  this.registerEvent(this.app.metadataCache.on('changed',file=>{if(currentFile()?.path===file.path)inspectCurrent();}));
  const notify=(path:string,kind:'modify'|'delete'|'rename',old?:string)=>{
   for(const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE))if(leaf.view instanceof ReadingView)safe(()=>leaf.view instanceof ReadingView?leaf.view.fileChanged(path,kind,old):Promise.resolve());
  };
  this.registerEvent(this.app.metadataCache.on('changed',file=>notify(file.path,'modify')));
  this.registerEvent(this.app.metadataCache.on('resolved',()=>notify('*','modify')));
  this.registerEvent(this.app.vault.on('delete',file=>notify(file.path,'delete')));
  this.registerEvent(this.app.vault.on('rename',(file,old)=>{this.store.rename(old,file.path);notify(file.path,'rename',old);}));
  this.registerEvent(this.app.workspace.on('active-leaf-change',leaf=>{if(leaf?.view instanceof ReadingView){const s=leaf.view.snapshot();if(s)this.store.update(s);}}));
 }
 private async newView():Promise<ReadingView>{const leaf=this.app.workspace.getLeaf('tab');await leaf.setViewState({type:VIEW_TYPE,active:true});return leaf.view as ReadingView;}
 private async openSnapshot(s:Snapshot):Promise<void>{await (await this.newView()).restore(s);}
 onunload():void {this.secrets?.dispose();this.tasks?.stopAll();this.materials?.stopAll();this.components?.stop();this.app.workspace.detachLeavesOfType(CHAT_VIEW_TYPE);this.app.workspace.detachLeavesOfType(VIEW_TYPE);void this.store.flush().catch(()=>{});}
}
