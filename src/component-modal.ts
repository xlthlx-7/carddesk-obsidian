import {App,Modal} from 'obsidian';
import {DoclingComponents,ComponentState,componentStages} from './docling-components';
export class ComponentsModal extends Modal {
 private closed=false;private working=false;private controller?:AbortController;private state?:ComponentState;private error='';
 constructor(app:App,private components:DoclingComponents){super(app);}
 async onOpen(){this.closed=false;await this.refresh();}
 private async refresh(){this.state=await this.components.inspect();if(!this.closed)this.render();}
 private render(){
  this.contentEl.empty();this.contentEl.createEl('h2',{text:'本地文档解析组件'});
  this.contentEl.createEl('p',{text:'同一电脑用户的多个Vault共用。只安装程序与模型，不读取或上传材料；材料、聊天与任务仍保存在各库。'});
  this.contentEl.createEl('p',{text:'模型约164MiB，依赖环境实测约1.2GiB，另需Python和下载缓存，建议预留4GiB。下载量随平台与缓存变化；来源为GitHub、PyPI及Hugging Face。'});
  this.contentEl.createEl('p',{text:'状态：'+(this.state?.status??'missing')+(this.state?.stage?' · '+componentStages[this.state.stage]:''),attr:{role:'status'}});
  this.contentEl.createEl('p',{text:'组件版本：'+(this.state?.version??'未安装')});
  this.contentEl.createEl('p',{text:'共用位置：'+this.components.root});
  if(this.error)this.contentEl.createEl('p',{text:this.error});
  if(this.working){const b=this.contentEl.createEl('button',{text:'停止组件准备'});b.onclick=()=>this.controller?.abort();return;}
  const refresh=this.contentEl.createEl('button',{text:'刷新状态'});refresh.onclick=()=>{void this.refresh();};
  if(this.state?.status!=='ready'){const b=this.contentEl.createEl('button',{text:'同意下载并安装组件'});b.onclick=()=>{void this.install();};}
  this.contentEl.createEl('p',{text:'停止或失败不影响材料，可重试并复用已下载缓存，也可返回快速整理。关闭本窗口会停止本窗口发起的安装；其他库的安装不会被本窗口关闭。'});
 }
 private async install(){if(this.working)return;this.working=true;this.error='';this.controller=new AbortController();this.render();try{await this.components.install(s=>{this.state=s;if(!this.closed)this.render();},this.controller.signal);}catch(e){this.error=String(e);}finally{this.working=false;if(!this.closed)await this.refresh();}}
 onClose(){this.closed=true;this.controller?.abort();}
}
