import {App, FileSystemAdapter, Modal, Notice} from 'obsidian';
import * as path from 'node:path';
import {InstallPreview, InstallResult, VaultChoice, VaultInstaller} from './vault-installer';
interface Row {vault:VaultChoice;selected:boolean;configDir:string;}
export class VaultInstallerModal extends Modal {
 private installer!:VaultInstaller;
 private rows:Row[]=[];
 private busy=false;
 private closed=false;
 private stage:'choose'|'preview'|'results'='choose';
 private preview:InstallPreview|null=null;
 private results:InstallResult[]=[];
 private message='';
 private manualPath='';
 constructor(app:App,private pluginDir?:string,private ended:()=>void=()=>{},private suppliedInstaller?:VaultInstaller){super(app);}
 async onOpen(){
  this.closed=false;this.modalEl.addClass('carddesk-installer-modal');
  const adapter=this.app.vault.adapter;if(!(adapter instanceof FileSystemAdapter)){this.message='多库安装仅支持桌面文件系统';this.render();return;}
  const root=adapter.getBasePath();this.installer=this.suppliedInstaller??new VaultInstaller(path.resolve(root,this.pluginDir??path.join(this.app.vault.configDir,'plugins','carddesk')),root);
  await this.run(()=>this.load());
 }
 onClose(){this.closed=true;this.contentEl.empty();this.ended();}
 private async run(work:()=>Promise<void>){if(this.busy||this.closed)return;this.busy=true;this.message='';this.render();try{await work();}catch(e){this.message=String(e);}finally{this.busy=false;if(!this.closed)this.render();}}
 private button(host:HTMLElement,text:string,work:()=>Promise<void>,primary=false,disabled=false){const b=host.createEl('button',{text,cls:primary?'mod-cta':''});b.disabled=this.busy||disabled;b.onclick=()=>{void this.run(work);};return b;}
 private async load(){const found=await this.installer.discover();this.rows=found.vaults.map(v=>({vault:v,selected:false,configDir:v.configDirs.length===1?v.configDirs[0]:''}));this.message=found.warning;this.preview=null;this.stage='choose';}
 private async add(){
  if(!this.manualPath.trim())throw Error('请填写Vault文件夹的绝对路径');const vault=await this.installer.describe(this.manualPath.trim());if(vault.error)throw Error(vault.error);if(this.rows.some(r=>r.vault.path===vault.path))throw Error('该Vault已在列表中');this.rows.push({vault,selected:false,configDir:vault.configDirs.length===1?vault.configDirs[0]:''});this.manualPath='';this.preview=null;
 }
 private async makePreview(){
  const selected=this.rows.filter(r=>r.selected);if(selected.some(r=>!r.configDir))throw Error('请为选中的Vault选择实际使用的配置目录');this.preview=await this.installer.preview(selected.map(r=>({path:r.vault.path,configDir:r.configDir})));this.stage='preview';
 }
 private async install(){
  const preview=this.preview;if(!preview)throw Error('请先预览');this.results=[];
  this.results=await this.installer.apply(preview.id,result=>{this.results.push(result);if(!this.closed)this.render();});this.stage='results';
  if(this.closed)new Notice('接页多库安装完成：'+this.results.filter(r=>r.status==='installed'||r.status==='updated').length+'个库成功，'+this.results.filter(r=>r.status==='failed').length+'个未完成；可重新打开工具检查状态');
 }
 private render(){
  if(this.closed)return;const el=this.contentEl;el.empty();el.createEl('h2',{text:'多库安装与更新'});
  el.createEl('p',{text:'只安装或替换 main.js、manifest.json、styles.css。各库的配置、聊天、阅读路径、草稿、笔记和拆卡任务均保留；不会复制当前库的数据。'});
  if(this.message){const status=el.createEl('p',{text:this.message,cls:'carddesk-installer-status'});status.setAttribute('role','status');}
  if(this.busy)el.createEl('p',{text:this.stage==='preview'?'正在处理已确认的目标，请等待完成。关闭窗口不会取消已开始的程序更新。':'正在读取或准备，请稍候……',cls:'carddesk-chat-muted'});
  if(!this.installer)return;
  if(this.stage==='choose'){
   el.createEl('p',{text:'勾选要安装接页的Vault。默认不选择任何库；当前运行库不更新。'});
   for(const row of this.rows){const box=el.createDiv({cls:'carddesk-installer-vault'}),label=box.createEl('label',{cls:'carddesk-installer-choice'}),check=label.createEl('input',{type:'checkbox'});check.setAttribute('aria-label','选择Vault '+row.vault.name);check.checked=row.selected;check.disabled=this.busy||row.vault.current||!!row.vault.error;label.createEl('strong',{text:row.vault.name+(row.vault.current?'（当前库）':'')});box.createEl('small',{text:row.vault.path});check.onchange=()=>{row.selected=check.checked;this.preview=null;};
    if(row.vault.error)box.createEl('p',{text:row.vault.error,cls:'carddesk-chat-muted'});
    if(row.vault.configDirs.length>1){const field=box.createEl('label');field.appendText('使用的配置目录 ');const select=field.createEl('select');select.setAttribute('aria-label','配置目录 '+row.vault.name);select.createEl('option',{text:'请选择实际使用的配置目录',value:''});for(const dir of row.vault.configDirs)select.createEl('option',{text:dir,value:dir});select.value=row.configDir;select.disabled=this.busy||row.vault.current;select.onchange=()=>{row.configDir=select.value;this.preview=null;};}
    else if(row.configDir)box.createEl('small',{text:'配置目录：'+row.configDir});
   }
   const manual=el.createEl('details');manual.createEl('summary',{text:'手动添加未列出的Vault'});const input=manual.createEl('input',{type:'text',placeholder:'粘贴Vault文件夹的绝对路径'});input.setAttribute('aria-label','手动添加Vault路径');input.value=this.manualPath;input.disabled=this.busy;input.oninput=()=>this.manualPath=input.value;this.button(manual,'添加到列表',()=>this.add());
   const actions=el.createDiv({cls:'carddesk-installer-actions'});this.button(actions,'预览所选库的变更',()=>this.makePreview(),true);this.button(actions,'刷新Vault列表',()=>this.load());
  }else if(this.preview){
   el.createEl('p',{text:'程序来源：当前库已安装的接页 '+this.preview.version+' · 构建 '+this.preview.build});
   el.createEl('p',{text:'更新前请关闭目标Vault的窗口，或先禁用目标库中的接页。更新不会自动启用插件；新库安装后需手动启用，已启用的库请重启加载。',cls:'carddesk-chat-muted'});
   const labels={install:'新安装',repair:'修复不完整安装',update:'更新程序',same:'程序已一致',blocked:'暂不能处理'};
   for(const target of this.preview.targets){const row=el.createDiv({cls:'carddesk-installer-vault'});row.createEl('strong',{text:path.basename(target.path)+' · '+labels[target.action]});row.createEl('small',{text:target.path});row.createEl('small',{text:target.configDir+' · '+target.version+' → '+this.preview.version});
    if(target.error)row.createEl('p',{text:target.error});if(target.recovery)this.button(row,'恢复未完成的更新',async()=>{await this.installer.recover(target);this.message='程序恢复或更新锁清理完成，请重新预览。';this.preview=null;this.stage='choose';});
   }
   if(this.results.length){const status=el.createDiv();status.setAttribute('role','status');for(const r of this.results)status.createEl('p',{text:path.basename(r.path)+'：'+r.message});}
   if(this.stage==='results'){
    el.createEl('h3',{text:'处理结果'});for(const result of this.results){const row=el.createDiv({cls:'carddesk-installer-vault'});row.createEl('strong',{text:path.basename(result.path)+' · '+({installed:'安装完成',updated:'更新完成',unchanged:'未改动',failed:'未完成'})[result.status]});row.createEl('p',{text:result.message});if(result.backup)row.createEl('small',{text:'程序备份：'+result.backup});}
    this.button(el,'返回选择Vault',async()=>{this.stage='choose';this.preview=null;this.results=[];});
   }else{
    const count=this.preview.targets.filter(t=>['install','repair','update'].includes(t.action)).length;
    el.createEl('p',{text:count+'个库将更新程序；执行前会再次核对来源和目标。原程序会单独备份，失败时尝试恢复程序。'});
    const actions=el.createDiv({cls:'carddesk-installer-actions'});this.button(actions,'确认安装／更新 '+count+' 个Vault',()=>this.install(),true,count===0);this.button(actions,'返回修改选择',async()=>{this.stage='choose';this.preview=null;this.results=[];});
   }
  }
 }
}
