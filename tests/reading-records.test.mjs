import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';
const mock=`export class Modal {constructor(app){this.app=app;this.contentEl=document.createElement('div');this.modalEl=document.createElement('div');this.modalEl.append(this.contentEl);}open(){document.body.append(this.modalEl);this.onOpen?.();}close(){this.onClose?.();this.modalEl.remove();}};`;
const out=await build({entryPoints:['src/reading-records.ts','src/path-store.ts'],bundle:true,write:false,outdir:'out',format:'esm',plugins:[{name:'mock',setup(b){b.onResolve({filter:/^obsidian$/},()=>({path:'obsidian',namespace:'mock'}));b.onResolve({filter:/path-dialogs/},()=>({path:'dialogs',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.path==='dialogs'?'export const ask=(...args)=>globalThis.recordAsk(...args);':mock,loader:'js'}));}}]});
const modules=await Promise.all(out.outputFiles.map(f=>import('data:text/javascript;base64,'+Buffer.from(f.text).toString('base64'))));
const {ReadingRecordsModal}=modules.find(m=>m.ReadingRecordsModal),{PathStore}=modules.find(m=>m.PathStore);
const sample=(id='one',name='原路径')=>({schemaVersion:1,id,name,rootNodeId:'r',activeNodeId:'r',nodes:[{nodeId:'r',parentId:null,filePath:'A.md'}]});
function setup(current=sample()){
 const dom=new JSDOM('<!doctype html><body></body>');globalThis.document=dom.window.document;
 const p=dom.window.HTMLElement.prototype;p.createEl=function(tag,o={}){const e=document.createElement(tag);if(o.text)e.textContent=o.text;if(o.cls)e.className=o.cls;this.append(e);return e;};p.createDiv=function(o){return this.createEl('div',o);};p.empty=function(){this.replaceChildren();};p.addClass=function(c){this.classList.add(c);};
 const writes=[],opened=[],store=new PathStore(async d=>writes.push(d),()=>{});store.data.paths=[sample()];store.data.lastSession=sample('last');
 const modal=new ReadingRecordsModal({},store,current,async s=>opened.push(s));modal.open();
 const button=text=>[...modal.contentEl.querySelectorAll('button')].find(b=>b.textContent===text);
 return {store,modal,writes,opened,button};
}
test('reading records saves a captured current path, renames without changing branches, opens and deletes only records',async()=>{
 const {store,modal,opened,button}=setup();const before=structuredClone(store.data.paths[0].nodes);
 globalThis.recordAsk=async()=> '重命名';await modal.rename('one');assert.equal(store.data.paths[0].name,'重命名');assert.deepEqual(store.data.paths[0].nodes,before);
 globalThis.recordAsk=async()=> '当前保存';store.data.lastSession=sample('last','其他页面');await modal.saveCurrent();assert.equal(store.data.paths[1].name,'当前保存');assert.equal(store.data.paths[1].nodes[0].filePath,'A.md');
 globalThis.recordAsk=async()=> '删除';await modal.remove('one');assert.equal(store.data.paths.length,1);
 await modal.openRecord(store.data.paths[0].id);assert.equal(opened.length,1);assert.deepEqual(opened[0].nodes,before);assert.equal(modal.closed,true);
});
test('empty/currentless history disables unavailable actions; cancel and duplicate names preserve records',async()=>{
 const {store,modal,button}=setup(null);assert.equal(button('保存当前路径').disabled,true);
 store.data.paths.push(sample('two','另一条'));globalThis.recordAsk=async()=> '另一条';await assert.rejects(modal.rename('one'),/同名/);assert.equal(store.data.paths[0].name,'原路径');
 globalThis.recordAsk=async()=> null;await modal.remove('one');assert.equal(store.data.paths.length,2);
 store.data.paths=[];store.data.lastSession=null;modal.render();assert.equal(button('继续上次阅读').disabled,true);assert.match(modal.contentEl.textContent,/还没有保存/);
});
test('history write failures retain durable records and surface an error; closing during a prompt does not write',async()=>{
 const {store,modal,writes}=setup();store.write=async()=>{throw Error('磁盘不可写');};globalThis.recordAsk=async()=> '删除';await modal.run(()=>modal.remove('one'));assert.equal(store.data.paths.length,1);assert.match(modal.contentEl.textContent,/磁盘不可写/);
 let resolve;globalThis.recordAsk=()=>new Promise(r=>resolve=r);const pending=modal.rename('one');modal.close();resolve('关闭后重命名');await pending;assert.equal(writes.length,0);assert.equal(store.data.paths[0].name,'原路径');
});
test('queued autosave cannot overwrite newly saved names or the advanced command preference',async()=>{
 const {store}=setup();let release;store.write=async()=>new Promise(r=>release=r);
 const setting=store.setAdvancedCommands(true);await new Promise(r=>setImmediate(r));store.update(sample('last','自动进度'));const flush=store.flush();release();await setting;
 await new Promise(r=>setImmediate(r));release();await flush;assert.equal(store.data.advancedCommands,true);
 const good=[];store.write=async d=>good.push(d);await store.renamePath('one','新名称');await store.flush();assert.equal(good.at(-1).paths[0].name,'新名称');assert.equal(good.at(-1).advancedCommands,true);
 store.write=async()=>{throw Error('磁盘');};await assert.rejects(store.renamePath('one','不应保存'));await assert.rejects(store.delete('one'));await assert.rejects(store.setAdvancedCommands(false));assert.equal(store.data.paths[0].name,'新名称');assert.equal(store.data.advancedCommands,true);
});


test('a legacy named path id last does not collide with the automatic session shortcut',async()=>{
 const {store,modal,opened}=setup();store.data.paths=[sample('last','命名路径')];store.data.lastSession=sample('session','自动进度');await modal.openRecord('last');assert.equal(opened[0].name,'命名路径');
 const restored=new PathStore(async()=>{},()=>{});restored.load({...store.data,advancedCommands:true});assert.equal(restored.data.advancedCommands,true);
});
