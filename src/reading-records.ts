import {App, Modal} from 'obsidian';
import {PathStore, Snapshot, validateSnapshot} from './path-store';
import {ask} from './path-dialogs';

export class ReadingRecordsModal extends Modal {
 private busy=false;
 private closed=false;
 private message='';
 constructor(app:App,private store:PathStore,private current:Snapshot|null,private openReading:(s:Snapshot)=>Promise<void>){super(app);if(current)this.current=validateSnapshot(current);}
 onOpen(){this.closed=false;this.modalEl.addClass('carddesk-records-modal');this.render();}
 onClose(){this.closed=true;this.contentEl.empty();}
 private button(host:HTMLElement,text:string,work:()=>Promise<void>,disabled=false){const b=host.createEl('button',{text});b.disabled=this.busy||disabled;b.onclick=()=>{void this.run(work);};return b;}
 private async run(work:()=>Promise<void>){if(this.busy||this.closed)return;this.busy=true;this.message='';this.render();try{await work();}catch(e){this.message=String(e);}finally{this.busy=false;if(!this.closed)this.render();}}
 private async openRecord(id:string|null){const s=id===null?this.store.data.lastSession:this.store.data.paths.find(p=>p.id===id);if(!s)throw Error('阅读记录已不存在');await this.openReading(validateSnapshot(s));this.close();}
 private async saveCurrent(){
  if(!this.current)return;const name=await ask(this.app,'保存阅读记录名称',this.current.name);if(!name||this.closed)return;
  if(name.length>120)throw Error('名称最多120个字符');
  const old=this.store.data.paths.find(p=>p.name===name);
  if(old&&await ask(this.app,'输入“覆盖”确认替换同名阅读记录')!=='覆盖')return;if(this.closed)return;
  await this.store.save({...this.current,name,id:old?.id??crypto.randomUUID()});this.message='阅读记录已保存';
 }
 private async rename(id:string){const record=this.store.data.paths.find(p=>p.id===id);if(!record)return;const name=await ask(this.app,'重命名阅读记录',record.name);if(!name||this.closed)return;await this.store.renamePath(id,name);this.message='名称已更新';}
 private async remove(id:string){const record=this.store.data.paths.find(p=>p.id===id);if(!record)return;if(await ask(this.app,'输入“删除”确认删除“'+record.name+'”的阅读记录（不删除笔记）')!=='删除'||this.closed)return;await this.store.delete(id);this.message='阅读记录已删除，笔记保留';}
 private render(){
  const el=this.contentEl;el.empty();el.createEl('h2',{text:'阅读记录'});
  const top=el.createDiv({cls:'carddesk-record-actions'});
  this.button(top,'继续上次阅读',()=>this.openRecord(null),!this.store.data.lastSession);
  this.button(top,'保存当前路径',()=>this.saveCurrent(),!this.current);
  if(!this.current)el.createEl('p',{text:'从渐进阅读页打开这里，即可保存当前展开的路径。',cls:'carddesk-chat-muted'});
  if(this.message){const status=el.createEl('p',{text:this.message});status.setAttribute('role','status');}
  el.createEl('h3',{text:'已保存的路径'});
  if(!this.store.data.paths.length)el.createEl('p',{text:'还没有保存的路径。阅读进度会自动保存，也可以为当前路径命名，方便以后回来。'});
  for(const record of this.store.data.paths){
   const row=el.createDiv({cls:'carddesk-record-row'}),info=row.createDiv({cls:'carddesk-record-info'});info.createEl('strong',{text:record.name});info.createEl('small',{text:record.nodes.length+'张展开卡片 · '+record.nodes[0].filePath});
   const actions=row.createDiv({cls:'carddesk-record-actions'});this.button(actions,'打开',()=>this.openRecord(record.id));this.button(actions,'重命名',()=>this.rename(record.id));this.button(actions,'删除',()=>this.remove(record.id));
  }
 }
}
