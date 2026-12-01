import {test} from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const host=`export class TFile{constructor(path){this.path=path;this.extension=path.split('.').pop();this.stat={size:10};}};export class MarkdownView{};export class Modal{};export class Notice{constructor(message){globalThis.entryNotices.push(message);}};
export class Plugin{commands=[];views={};tabs=[];constructor(app){this.app=app;this.manifest={dir:'.obsidian/plugins/carddesk'};}async loadData(){return globalThis.entryData;}async saveData(v){globalThis.entrySaved=v;}registerView(id,fn){this.views[id]=fn;}addCommand(c){this.commands.push(c);}addSettingTab(t){this.tabs.push(t);}registerEvent(){}};
globalThis.entryHost={TFile,MarkdownView};`;
const stubs=`export class DoclingComponents{constructor(){this.root='/shared/components';}stop(){}};export class ComponentsModal{open(){}};export const CHAT_VIEW_TYPE='chat',VIEW_TYPE='read';export class ReadingView{snapshot(){return globalThis.entrySnapshot??null;}};export class ChatView{constructor(){}async setContext(...args){globalThis.entryContexts.push(args);}};export class CodexAgent{};export class ProviderAgent{};export class AgentSecrets{};export const installDiagnostics=async()=>({});export const exportDiagnostics=async()=>'';
export const defaultAgentState=()=>({settings:{codexPath:'',model:'',cards:'Cards/Chat'},sessions:[],activeId:null});export const validateAgentState=a=>a;
export class ChatSettingsTab{constructor(app,p,get,save,tools){this.tools=tools;}};
export class DocumentTaskEngine{stopAll(){}};export class SampleTaskEngine{stopAll(){}};export class CardTaskStore{};export class CardTaskEngine{constructor(){}stopAll(){}};export class MaterialImports{stopAll(){}};
export const supportedMaterial=ext=>['md','pdf','png'].includes(ext);
export class VaultInstallerModal{open(){}};export class CardTaskModal{constructor(app,engine,open,end,file,materials,components,entry){this.entry=entry;this.file=file;this.read=open;globalThis.entryTasks.push(this);}open(){}};
export class ReadingRecordsModal{constructor(app,store,current){this.current=current;globalThis.entryRecords.push(this);}open(){}};
export class InstructionModal{open(){globalThis.entryTools.push('export');}};export const selectPackage=()=>globalThis.entryTools.push('check');export const previewMetadataMigration=()=>globalThis.entryTools.push('migrate');
export const legacyMetadata=body=>body.includes('Sources:');export const splitFrontmatter=text=>({body:text});export const ask=async()=>null;
export class Choose{constructor(app,items,chosen,placeholder){Object.assign(this,{items,chosen,placeholder});globalThis.entryChoosers.push(this);}open(){}};
globalThis.entryClasses={ReadingView,ChatView};`;
const out=await build({entryPoints:['src/main.ts'],bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'entry',setup(b){b.onResolve({filter:/^obsidian$/},()=>({path:'host',namespace:'mock'}));b.onResolve({filter:/^\.\//},a=>a.importer.endsWith('/src/main.ts')&&!a.path.includes('path-store')?{path:'stubs',namespace:'mock'}:null);b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.path==='host'?host:stubs,loader:'js'}));}}]});
const {default:Plugin}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'));
const tick=()=>new Promise(r=>setImmediate(r));
async function setup(){
 globalThis.entryData=null;globalThis.entryNotices=[];globalThis.entryContexts=[];globalThis.entryTasks=[];globalThis.entryRecords=[];globalThis.entryTools=[];globalThis.entryChoosers=[];globalThis.entrySnapshot=null;
 const file=new entryHost.TFile('示例.md'),markdown=new entryHost.MarkdownView();markdown.file=file;
 let active=markdown,selected=file;const events={};const app={workspace:{getActiveFile:()=>selected,getActiveViewOfType:T=>active instanceof T?active:null,getLeavesOfType:()=>[],getRightLeaf:()=>{const leaf={view:new entryClasses.ChatView(),setViewState:async()=>{}};return leaf;},revealLeaf:async()=>{},onLayoutReady:fn=>fn(),on:(name,fn)=>{events[name]=fn;}},vault:{getAbstractFileByPath:path=>path===file.path?file:null,getMarkdownFiles:()=>[file],cachedRead:async()=> '# 普通正文',on:()=>{}},metadataCache:{on:()=>{}}};
 const plugin=new Plugin(app);await plugin.onload();await tick();return {plugin,file,setActive:(view,f)=>{active=view;selected=f;},cmd:id=>plugin.commands.find(c=>c.id===id)};
}
test('six primary commands are visible by default; advanced commands are opt-in and old ids remain',async()=>{
 const {plugin,cmd}=await setup();const visible=()=>plugin.commands.filter(c=>!c.checkCallback||c.checkCallback(true)).map(c=>c.name);
 assert.deepEqual(visible(),['讨论当前卡片','书籍 / 长文档拆卡','整理材料为卡片','渐进阅读当前笔记','继续上次阅读','阅读记录']);
 for(const id of ['split-current-note','save-reading-path','delete-reading-path','export-agent-instructions','check-agent-package','open-agent-chat'])assert.ok(cmd(id));
 const tools=plugin.tabs[0].tools;await tools.saveEnabled(true);assert.ok(visible().includes('导出 Agent 说明'));assert.equal(entrySaved.advancedCommands,true);await tools.saveEnabled(false);assert.equal(visible().length,6);
 cmd('export-agent-instructions').checkCallback(false);assert.deepEqual(entryTools,[]);tools.tools.find(t=>t.name==='导出 Agent 说明').run();assert.deepEqual(entryTools,['export']);
});
test('global organize opens empty preparation instead of importing the focused file; discussion can choose a card',async()=>{
 const {plugin,cmd,file,setActive}=await setup();cmd('open-card-tasks').callback();assert.equal(entryTasks[0].file,undefined);
 // A new plugin instance has no open task modal.
 const next=await setup();next.setActive(null,null);next.cmd('open-card-tasks').callback();assert.equal(entryTasks[0].file,undefined);
 next.cmd('ask-agent-current-card').callback();await tick();assert.equal(entryChoosers.at(-1).placeholder,'选择要讨论的卡片');entryChoosers.at(-1).chosen('示例.md');await tick();assert.equal(entryContexts.at(-1)[0],'示例.md');
});
test('recovery command only appears when drafts exist; records receive the active reading snapshot',async()=>{
 const {plugin,cmd,setActive}=await setup();assert.equal(cmd('restore-card-edit').checkCallback(true),false);plugin.store.data.drafts=[{id:'draft',path:'示例.md',base:'',text:'保留'}];assert.equal(cmd('restore-card-edit').checkCallback(true),true);
 const snapshot={schemaVersion:1,id:'session',name:'当前',rootNodeId:'r',activeNodeId:'r',nodes:[{nodeId:'r',parentId:null,filePath:'示例.md'}]};globalThis.entrySnapshot=snapshot;setActive(new entryClasses.ReadingView(),null);cmd('restore-reading-path').callback();assert.deepEqual(entryRecords[0].current,snapshot);
});

test('opening an existing task entry reuses its reading tab without resetting its tree',async()=>{
 const {plugin,cmd}=await setup(),view=new entryClasses.ReadingView(),leaf={view};globalThis.entrySnapshot={rootNodeId:'1',nodes:[{nodeId:'1',filePath:'Cards/入口.md'},{nodeId:'2',filePath:'Cards/子卡.md'}]};let revealed;plugin.app.workspace.getLeavesOfType=()=>[leaf];plugin.app.workspace.revealLeaf=async l=>revealed=l;cmd('open-card-tasks').callback();await entryTasks[0].read({path:'Cards/入口.md'});assert.equal(revealed,leaf);assert.equal(entrySnapshot.nodes.length,2);
});

test('book command opens the same task flow in book mode and settings expose shared components',async()=>{const f=await setup();f.cmd('open-book-card-tasks').callback();assert.equal(entryTasks[0].entry,'book');assert.equal(entryTasks[0].file,undefined);assert.ok(f.plugin.tabs[0].tools.tools.some(t=>t.name==='本地文档解析组件'));});
