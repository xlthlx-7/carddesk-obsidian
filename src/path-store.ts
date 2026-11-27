import {EditDraft, validateEditDraft} from './edit-drafts';
import {AgentState, validateAgentState} from './chat-model';
export interface PathNode { nodeId:string; parentId:string|null; filePath:string; cardId?:string; }
export interface Snapshot { schemaVersion:1; id:string; name:string; rootNodeId:string; activeNodeId:string; nodes:PathNode[]; }
export interface PathData {schemaVersion:1; lastSession:Snapshot|null; paths:Snapshot[]; agent?:AgentState; drafts?:EditDraft[]; advancedCommands?:boolean;}
const clone=<T>(v:T):T=>JSON.parse(JSON.stringify(v));
export function validateSnapshot(value:unknown):Snapshot {
 const s=value as Snapshot;
 if (!s || s.schemaVersion!==1 || typeof s.id!=='string' || typeof s.name!=='string' || !Array.isArray(s.nodes) || !s.nodes.length || s.nodes.length>100) throw new Error('阅读路径格式或版本无效');
 const seen=new Set<string>();const siblings=new Set<string>();
 for(const [i,n] of s.nodes.entries()) {
  if (!n || typeof n.nodeId!=='string' || seen.has(n.nodeId) || typeof n.filePath!=='string' || !n.filePath.endsWith('.md') || n.filePath.startsWith('/') || n.filePath.split('/').includes('..') || (n.cardId!==undefined && typeof n.cardId!=='string')) throw new Error('阅读节点无效');
  if(i===0 ? n.parentId!==null || n.nodeId!==s.rootNodeId : typeof n.parentId!=='string' || !seen.has(n.parentId)) throw new Error('阅读父链无效');
  const key=JSON.stringify([n.parentId,n.filePath]);if(siblings.has(key))throw new Error('重复兄弟节点');siblings.add(key);seen.add(n.nodeId);
 }
 if(typeof s.activeNodeId!=='string')throw new Error('焦点无效');
 return clone({...s,activeNodeId:seen.has(s.activeNodeId)?s.activeNodeId:s.rootNodeId});
}
export class PathStore {
 data:PathData={schemaVersion:1,lastSession:null,paths:[]};
 private timer:ReturnType<typeof setTimeout>|undefined;
 private queue=Promise.resolve();
 blocked=false;
 constructor(private write:(v:PathData)=>Promise<void>,private failed:(e:unknown)=>void){}
 load(raw:unknown):void {
  if(raw==null)return;
  try {
   const d=raw as PathData;if(d.schemaVersion!==1 || !Array.isArray(d.paths))throw new Error('保存数据版本无效');
   this.data={schemaVersion:1,lastSession:d.lastSession===null?null:validateSnapshot(d.lastSession),paths:d.paths.map(validateSnapshot)};
   if(d.advancedCommands!==undefined){if(typeof d.advancedCommands!=='boolean')throw Error('高级命令设置无效');this.data.advancedCommands=d.advancedCommands;}
   if(d.drafts!==undefined){if(!Array.isArray(d.drafts)||d.drafts.length>20)throw Error('编辑草稿数据无效');this.data.drafts=d.drafts.map(validateEditDraft);if(new Set(this.data.drafts.map(v=>v.id)).size!==this.data.drafts.length)throw Error('草稿 ID 重复');}
   if(d.agent!==undefined){this.data.agent=validateAgentState(d.agent);for(const s of this.data.agent.sessions)for(const m of s.messages)if(m.status==='pending')m.status='interrupted';}
   if(new Set(this.data.paths.map(p=>p.id)).size!==this.data.paths.length)throw new Error('快照 ID 重复');
  } catch(e){this.blocked=true;this.failed(e);}
 }
 async setDraft(raw:EditDraft):Promise<void>{
  if(this.blocked)throw Error('原保存数据不可写');const draft=validateEditDraft(raw);
  const next=this.queue.then(async()=>{
   const drafts=clone(this.data.drafts??[]),index=drafts.findIndex(d=>d.id===draft.id);
   if(index<0){if(drafts.length>=20)throw Error('未保存草稿已达 20 份，请先恢复或放弃旧草稿');drafts.push(draft);}else drafts[index]=draft;
   await this.write(clone({...this.data,drafts}));this.data.drafts=drafts;
  });this.queue=next.catch(e=>{this.failed(e);});return next;
 }
 async deleteDraft(id:string):Promise<void>{
  if(this.blocked)throw Error('原保存数据不可写');
  const next=this.queue.then(async()=>{const drafts=(this.data.drafts??[]).filter(d=>d.id!==id);await this.write(clone({...this.data,drafts}));this.data.drafts=drafts;});
  this.queue=next.catch(e=>{this.failed(e);});return next;
 }
 async setAgent(agent:AgentState):Promise<void>{
  if(this.blocked)throw new Error('原保存数据不可写');const accepted=validateAgentState(agent);
  // Publish chat state only after its queued disk write succeeds.
  const next=this.queue.then(async()=>{await this.write(clone({...this.data,agent:accepted}));this.data.agent=accepted;});
  this.queue=next.catch(e=>{this.failed(e);});return next;
 }
 update(s:Snapshot):void {if(this.blocked)return;this.data.lastSession=validateSnapshot(s);clearTimeout(this.timer);this.timer=setTimeout(()=>{void this.flush().catch(()=>{});},250);}
 private changePaths(change:(paths:Snapshot[])=>Snapshot[]):Promise<void>{
  if(this.blocked)return Promise.reject(Error('原保存数据不可写'));
  const next=this.queue.then(async()=>{const paths=change(clone(this.data.paths));await this.write(clone({...this.data,paths}));this.data.paths=paths;});
  this.queue=next.catch(e=>this.failed(e));return next;
 }
 async save(raw:Snapshot):Promise<void>{const s=validateSnapshot(raw);await this.changePaths(paths=>{const i=paths.findIndex(p=>p.id===s.id);if(i<0)paths.push(s);else paths[i]=s;return paths;});}
 async renamePath(id:string,name:string):Promise<void>{
  name=name.trim();if(!name||name.length>120)throw Error('名称须为1～120个字符');
  await this.changePaths(paths=>{const item=paths.find(p=>p.id===id);if(!item)throw Error('阅读记录已不存在');if(paths.some(p=>p.id!==id&&p.name===name))throw Error('已有同名阅读记录，请换一个名称');item.name=name;return paths;});
 }
 async delete(id:string):Promise<void>{await this.changePaths(paths=>paths.filter(p=>p.id!==id));}
 async setAdvancedCommands(value:boolean):Promise<void>{
  if(this.blocked)throw Error('原保存数据不可写');
  const next=this.queue.then(async()=>{await this.write(clone({...this.data,advancedCommands:value}));this.data.advancedCommands=value;});this.queue=next.catch(e=>this.failed(e));await next;
 }
 async flush():Promise<void>{clearTimeout(this.timer);if(this.blocked)return;const next=this.queue.then(()=>{const data=clone(this.data);if(this.data.agent)data.agent=clone(this.data.agent);else delete data.agent;if(this.data.drafts)data.drafts=clone(this.data.drafts);else delete data.drafts;return this.write(data);});this.queue=next.catch(e=>{this.failed(e);});return next;}
 rename(oldPath:string,newPath:string):void {
  if(this.blocked)return;
  for(const s of [this.data.lastSession,...this.data.paths])if(s)for(const n of s.nodes)if(n.filePath===oldPath || n.filePath.startsWith(oldPath+'/'))n.filePath=newPath+n.filePath.slice(oldPath.length);
  void this.flush().catch(()=>{});
 }
}
