import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';

const mock = `
export class Component {
 children=[]; disposers=[];
 addChild(c){this.children.push(c);return c;}
 removeChild(c){this.children=this.children.filter(x=>x!==c);c.unload();return c;}
 registerDomEvent(el,type,fn,options){el.addEventListener(type,fn,options);this.disposers.push(()=>el.removeEventListener(type,fn,options));}
 unload(){for(const c of this.children)c.unload();for(const d of this.disposers)d();this.children=[];this.disposers=[];}
}
export class ItemView extends Component {constructor(leaf){super();this.app=leaf.app;this.contentEl=document.createElement('div');document.body.append(this.contentEl);}}
export class TFile {}
globalThis.MockFile=TFile;
export class Notice {constructor(message){globalThis.notices.push(message);}}
export const setIcon=(el,icon)=>{el.dataset.icon=icon;};
export const setTooltip=(el,label)=>{el.title=label;};
export const getLinkpath=s=>s.split('#')[0];
export class MarkdownRenderer {static async render(app,md,el,source,component){
 app.renders.push(source);app.markdown=md;
 if(app.renderGate) await app.renderGate;
 for(const ref of md.split(',')){const a=document.createElement('a');a.className='internal-link';a.dataset.href=ref;a.href='#';a.textContent=ref;el.append(a);}
 // Simulate the renderer's native handler: capture on card must suppress it.
 el.addEventListener('click',e=>{if(e.target.closest('a'))app.native.push(source);});
}}
`;
const bundle = await build({entryPoints:['src/reading-view.ts'],bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'mock-obsidian',setup(b){b.onResolve({filter:/^obsidian$/},()=>({path:'obsidian',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:mock,loader:'js'}));}}]});
const {ReadingView} = await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const settle=()=>new Promise(resolve=>setTimeout(resolve,10));
function setup(){
 const dom=new JSDOM('<!doctype html><body></body>',{url:'https://test.invalid'});
 globalThis.document=dom.window.document;globalThis.notices=[];
 const p=dom.window.HTMLElement.prototype;
 p.createEl=function(tag,o={}){const e=document.createElement(tag);if(o.cls)e.className=o.cls;if(o.text)e.textContent=o.text;this.append(e);return e;};
 p.createDiv=function(o){return this.createEl('div',o);};p.addClass=function(c){this.classList.add(c);};p.empty=function(){this.replaceChildren();};p.setText=function(t){this.textContent=t;};p.scrollIntoView=function(){};
 const files=Object.fromEntries(['A','B','C','D','image.png'].map(name=>[name,Object.assign(new globalThis.MockFile(),{path:'P0/'+name+(name.includes('.')?'':'.md'),basename:name,extension:name.includes('.')?'png':'md'})]));
 const text={A:'B,C',B:'D',C:'D',D:'A'};
 const app={native:[],renders:[],workspace:{openLinkText:async(...args)=>app.native.push(args)},metadataCache:{getFirstLinkpathDest:(ref,source)=>{assert.ok(source.startsWith('P0/'));return files[ref.replace(/^P0\//,'').replace(/\.md$/,'')];}},vault:{read:async f=>text[f.basename],process:async(f,transform)=>{text[f.basename]=transform(text[f.basename]);},cachedRead:async f=>text[f.basename],getAbstractFileByPath:path=>Object.values(files).find(f=>f.path===path),getMarkdownFiles:()=>Object.values(files).filter(f=>f.extension==='md')}};
 const view=new ReadingView({app});
 const click=(node,ref,options={})=>{const a=[...node.body.querySelectorAll('a')].find(a=>a.dataset.href===ref);assert.ok(a);const e=new dom.window.MouseEvent('click',{bubbles:true,cancelable:true,...options});a.dispatchEvent(e);return e;};
 return {view,files,app,dom,click};
}
test('links expand in place, shared targets remain independent, ancestor returns, close cleans components',async()=>{
 const {view,files,app,click}=setup();await view.onOpen();await view.openRoot(files.A);
 assert.equal(click(view.root,'B').defaultPrevented,true);await settle();
 click(view.root,'C');await settle();
 const [b,c]=view.root.children;click(b,'D');click(c,'D');await settle();
 assert.equal(view.count,5);assert.equal(b.children.length,1);assert.equal(c.children.length,1);
 click(b.children[0],'A');await settle();assert.equal(view.count,5);assert.equal(app.native.length,0);
 click(view.root,'B');await settle();assert.equal(view.count,3);assert.equal(view.children.length,3);
 await view.onClose();assert.equal(view.count,0);assert.equal(view.children.length,0);
});
test('modified clicks, heading, attachment and missing links keep native behavior; keyboard expands',async()=>{
 const {view,files,dom,app,click}=setup();app.vault.cachedRead=async()=> 'B,B#heading,image.png,missing';await view.openRoot(files.A);
 for(const [ref,options] of [['B',{metaKey:true}],['B#heading',{}],['image.png',{}],['missing',{}]]) assert.equal(click(view.root,ref,options).defaultPrevented,false);
 assert.equal(view.count,1);
 const a=view.root.body.querySelector('a');const event=new dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});a.dispatchEvent(event);await settle();assert.equal(event.defaultPrevented,true);assert.equal(view.count,2);await view.onClose();
});
test('pending reads do not resurrect a closed view',async()=>{
 const {view,files,app,click}=setup();await view.openRoot(files.A);let resolve;app.vault.cachedRead=()=>new Promise(r=>resolve=r);
 click(view.root,'B');click(view.root,'B');assert.equal(view.count,2);
 await view.onClose();resolve('D');await settle();assert.equal(view.count,0);assert.equal(view.children.length,0);assert.equal(view.contentEl.children.length,0);
});
test('older root reads cannot replace a newer root',async()=>{
 const {view,files,app}=setup();let resolve;
 app.vault.cachedRead=f=>f===files.A?new Promise(r=>resolve=r):Promise.resolve('A');
 const old=view.openRoot(files.A);await view.openRoot(files.B);resolve('B');await old;
 assert.equal(view.root.file,files.B);assert.equal(view.count,1);assert.equal(view.children.length,1);await view.onClose();
});
test('failed reads release slots, synchronize links, and allow retry',async()=>{
 const {view,files,app,click}=setup();await view.openRoot(files.A);
 app.vault.cachedRead=async()=>{throw new Error('disk failure');};click(view.root,'B');await settle();
 assert.equal(view.count,1);assert.equal(view.children.length,1);assert.equal(view.root.body.querySelector('a').getAttribute('aria-expanded'),'false');
 app.vault.cachedRead=async()=> 'A';click(view.root,'B');await settle();assert.equal(view.count,2);await view.onClose();
});
test('late render completion unloads resources after branch removal',async()=>{
 const {view,files,click}=setup();await view.openRoot(files.A);
 let resolve;view.app.renderGate=new Promise(r=>resolve=r);
 click(view.root,'B');await settle();const child=view.root.children[0];view.remove(child);resolve();await settle();
 assert.equal(child.disposed,true);assert.equal(child.body.childNodes.length,0);assert.equal(view.count,1);await view.onClose();
});
test('limit includes pending nodes and collapse returns focus to parent',async()=>{
 const {view,files,click}=setup();await view.openRoot(files.A);view.tree.limit=2;
 click(view.root,'B');await settle();click(view.root,'C');await settle();assert.equal(view.count,2);assert.ok(notices.length);
 const parent=view.root.section;click(view.root,'B');await settle();assert.equal(document.activeElement,parent);assert.equal(view.count,1);await view.onClose();
});

test('P0 presentation: no path toolbar or automatic root focus, child focus and parent return',async()=>{
 const {view,files,click}=setup();await view.openRoot(files.A);
 assert.equal(view.contentEl.querySelector('nav'),null);assert.notEqual(document.activeElement,view.root.section);
 click(view.root,'B');await settle();assert.equal(document.activeElement,view.root.children[0].section);
 const buttons=[...view.root.children[0].section.querySelectorAll('button')];buttons.find(b=>b.getAttribute('aria-label')==='返回上层').click();
 assert.equal(document.activeElement,view.root.section);assert.equal(view.count,2);await view.onClose();
});
test('round-trip preserves two shared instances, order and focus; missing parent retains descendants',async()=>{
 const {view,files,click}=setup();await view.openRoot(files.A);click(view.root,'B');await settle();click(view.root,'C');await settle();click(view.root.children[0],'D');await settle();click(view.root.children[1],'D');await settle();
 const s=view.snapshot();await view.onClose();await view.restore(s);assert.equal(view.count,5);assert.deepEqual(view.snapshot().nodes.map(n=>n.filePath),s.nodes.map(n=>n.filePath));assert.equal(document.activeElement,view.root.children[1].children[0].section);
 delete files.B;await view.restore(s);assert.equal(view.root.children[0].missing,true);assert.equal(view.root.children[0].children.length,1);assert.equal(view.count,5);await view.onClose();
});
test('modify keeps branches, rename updates snapshot, delete keeps placeholder and relink resolves it',async()=>{
 const {view,files,app,click}=setup();await view.openRoot(files.A);click(view.root,'B');await settle();click(view.root.children[0],'D');await settle();
 app.vault.cachedRead=async()=> 'C';await view.fileChanged(files.B.path,'modify');assert.equal(view.count,3);assert.match(view.root.children[0].section.textContent,/原链接已变更/);
 const old=files.B.path;files.B.path='P0/Renamed.md';files.B.basename='Renamed';await view.fileChanged(files.B.path,'rename',old);assert.equal(view.snapshot().nodes[1].filePath,'P0/Renamed.md');
 await view.fileChanged(files.B.path,'delete');assert.equal(view.root.children[0].missing,true);assert.equal(view.count,3);
 await view.relink(String(view.root.children[0].state.id),files.C);assert.equal(view.root.children[0].missing,false);assert.equal(view.snapshot().nodes[1].filePath,files.C.path);await view.onClose();
});
test('card identity relocation and duplicate identity ambiguity',async()=>{
 const {view,files,app}=setup();const ids=new Map([[files.A,'id-A']]);app.metadataCache.getFileCache=f=>({frontmatter:{card_id:ids.get(f)}});
 await view.openRoot(files.A);const s=view.snapshot();files.A.path='P0/Moved.md';await view.restore(s);assert.equal(view.snapshot().nodes[0].filePath,'P0/Moved.md');
 ids.set(files.B,'id-A');await view.restore(s);assert.equal(view.root.missing,true);await view.onClose();
});
test('external move arriving as delete then metadata change repairs identity placeholders',async()=>{
 const {view,files,app,click}=setup();app.metadataCache.getFileCache=f=>({frontmatter:{card_id:f===files.B?'b':undefined}});
 await view.openRoot(files.A);click(view.root,'B');await settle();await view.fileChanged(files.B.path,'delete');assert.equal(view.root.children[0].missing,true);
 app.vault.cachedRead=async()=> 'A';files.B.path='P0/Moved.md';files.B.basename='Moved';await view.fileChanged(files.B.path,'modify');assert.equal(view.root.children[0].missing,false);assert.equal(view.snapshot().nodes[1].filePath,'P0/Moved.md');await view.onClose();
});

test('P4 two views keep independent trees and closing one leaves the other usable',async()=>{
 const {view,files,app,click}=setup();
 const other=new ReadingView({app});
 await view.openRoot(files.A);await other.openRoot(files.A);
 click(view.root,'B');await settle();
 assert.equal(view.count,2);assert.equal(other.count,1);
 click(other.root,'C');await settle();
 assert.equal(view.root.children[0].file,files.B);assert.equal(other.root.children[0].file,files.C);
 await view.onClose();assert.equal(view.count,0);assert.equal(other.count,2);
 click(other.root.children[0],'D');await settle();assert.equal(other.count,3);
 await other.onClose();assert.equal(other.count,0);
});

test('per-card actions target the clicked card even when another branch owns focus',async()=>{
 const {view,files,app,click}=setup();const discussed=[];view.actions={discuss:async(f,choices)=>discussed.push({path:f.path,choices})};await view.openRoot(files.A);click(view.root,'B');await settle();click(view.root,'C');await settle();assert.equal(view.snapshot().nodes.find(n=>n.nodeId===view.snapshot().activeNodeId).filePath,files.C.path);
 const b=view.root.children[0];const buttons=[...b.section.querySelectorAll(':scope > .carddesk-heading > button')];buttons.find(v=>v.getAttribute('aria-label')==='与 Agent 讨论').click();buttons.find(v=>v.getAttribute('aria-label')==='编辑').click();await settle();assert.ok(b.editor);assert.equal(b.section.querySelector('textarea').value,'D');assert.equal(discussed[0].path,files.B.path);assert.deepEqual(discussed[0].choices,[files.A.path,files.B.path,files.C.path]);assert.equal(view.count,3);assert.equal(view.contentEl.querySelector('nav'),null);assert.ok(!buttons.some(b=>b.textContent==='原生打开'));await view.onClose();
});
test('inline edit exposes full metadata without opening another tab; reading still filters metadata',async()=>{
 const {view,files,app}=setup();const text='---\ncard_id: stable\nsources: [source]\n---\n# 标题\n> Sources: 来源\n> Raw: 原文.md\n> Updated: 2026-11-25\n\n> 正常引用\n正文';app.vault.cachedRead=app.vault.read=async()=>text;await view.openRoot(files.A);assert.ok(!app.markdown.includes('card_id'));assert.ok(app.markdown.includes('> 正常引用'));view.root.section.querySelector('button').click();await settle();assert.equal(view.root.section.querySelector('textarea').value,text);assert.equal(view.root.body.hidden,true);assert.equal(view.count,1);assert.equal(app.native.length,0);await view.onClose();
});
test('inline save and cancel preserve existing branches and restore reading',async()=>{
 const {view,files,app,click}=setup();const drafts=new Map();view.actions={discuss:async()=>{},persistDraft:async d=>drafts.set(d.id,{...d}),discardDraft:async id=>drafts.delete(id)};await view.openRoot(files.A);click(view.root,'B');await settle();const child=view.root.children[0];await view.editInline(view.root);view.root.section.querySelector('textarea').value='B,C,D';await view.root.editor.commit();assert.equal(await app.vault.read(files.A),'B,C,D');assert.equal(view.root.editor,undefined);assert.equal(view.root.body.hidden,false);assert.equal(view.root.children[0],child);assert.equal(drafts.size,0);await view.editInline(view.root);view.root.section.querySelector('textarea').value='放弃的修改';await view.root.editor.cancelEdit();assert.equal(await app.vault.read(files.A),'B,C,D');assert.equal(view.count,2);await view.onClose();
});
test('external writes, rename and delete prevent overwriting and preserve the edit draft',async()=>{
 const {view,files,app}=setup();const drafts=new Map();view.actions={discuss:async()=>{},persistDraft:async d=>drafts.set(d.id,{...d}),discardDraft:async id=>drafts.delete(id)};await view.openRoot(files.A);await view.editInline(view.root);view.root.section.querySelector('textarea').value='我的草稿';await app.vault.process(files.A,()=> '其他编辑器修改');await view.fileChanged(files.A.path,'modify');await view.root.editor.commit();assert.equal(await app.vault.read(files.A),'其他编辑器修改');assert.ok(view.root.editor);assert.match(view.root.section.textContent,/未覆盖/);assert.equal([...drafts.values()][0].text,'我的草稿');files.A.path='P0/Moved.md';await view.root.editor.commit();assert.equal(await app.vault.read(files.A),'其他编辑器修改');assert.match(view.root.section.textContent,/移动或删除/);await view.onClose();assert.equal([...drafts.values()][0].text,'我的草稿');
});
test('collapse/close persist unsaved text; restoring a draft keeps its original conflict base',async()=>{
 const {view,files,app,click}=setup();const drafts=new Map();view.actions={discuss:async()=>{},persistDraft:async d=>drafts.set(d.id,{...d}),discardDraft:async id=>drafts.delete(id)};await view.openRoot(files.A);click(view.root,'B');await settle();await view.editInline(view.root.children[0]);view.root.children[0].section.querySelector('textarea').value='未保存编辑';click(view.root,'B');await settle();assert.equal(view.count,1);const draft=[...drafts.values()][0];assert.equal(draft.text,'未保存编辑');await view.openRoot(files.B);await view.restoreEdit(draft);assert.equal(view.root.section.querySelector('textarea').value,'未保存编辑');await view.root.editor.commit();assert.equal(await app.vault.read(files.B),'未保存编辑');assert.equal(drafts.size,0);await view.onClose();
});
test('a view closed while loading an editor never creates a ghost editor or draft',async()=>{
 const {view,files,app}=setup();await view.openRoot(files.A);let release;app.vault.read=()=>new Promise(r=>release=r);const pending=view.editInline(view.root);await view.onClose();release('late');await pending;assert.equal(view.contentEl.querySelector('textarea'),null);assert.equal(view.count,0);
});
test('editing card_id on the same live file refreshes its identity without a missing placeholder',async()=>{
 const {view,files,app}=setup();let id='old';app.metadataCache.getFileCache=()=>({frontmatter:{card_id:id}});await view.openRoot(files.A);id='new';await view.fileChanged(files.A.path,'modify');assert.equal(view.root.missing,false);assert.equal(view.root.cardId,'new');await view.onClose();
});

test('discussion waits for saved file content and recovery focuses an already open editor',async()=>{const {view,files}=setup();let calls=0;view.actions={discuss:async()=>calls++};await view.openRoot(files.A);await view.editInline(view.root);view.root.section.querySelectorAll('button')[1].click();assert.equal(calls,0);assert.ok(notices.some(n=>n.includes('先保存或取消')));assert.equal(view.focusEdit(view.root.editor.id),true);assert.equal(view.focusEdit('missing'),false);await view.onClose();});

test('card header uses named icons; native editor saves the clicked card and preserves reading branches',async()=>{
 const {view,files,app,click}=setup();await view.openRoot(files.A);click(view.root,'B');await settle();const child=view.root.children[0];
 const buttons=[...child.section.querySelectorAll(':scope > .carddesk-heading > button')];assert.deepEqual(buttons.map(b=>b.getAttribute('aria-label')),['编辑','与 Agent 讨论','返回上层','收起']);assert.ok(buttons.every(b=>!b.textContent&&b.title&&b.dataset.icon));
 await view.editInline(child);child.section.querySelector('textarea').value='原生打开前保存';await child.editor.openNative();assert.equal(await app.vault.read(files.B),'原生打开前保存');assert.deepEqual(app.native,[['P0/B.md','','tab',{state:{mode:'source'}}]]);assert.equal(child.editor,undefined);assert.equal(view.root.children[0],child);assert.equal(view.count,2);await view.onClose();
});
test('native open refuses a stale inline draft; disk and unsaved text remain recoverable',async()=>{
 const {view,files,app}=setup();const drafts=new Map();view.actions={discuss:async()=>{},persistDraft:async d=>drafts.set(d.id,{...d}),discardDraft:async id=>drafts.delete(id)};await view.openRoot(files.A);await view.editInline(view.root);view.root.section.querySelector('textarea').value='未保存草稿';await app.vault.process(files.A,()=> '外部修改');await view.root.editor.openNative();assert.equal(app.native.length,0);assert.equal(await app.vault.read(files.A),'外部修改');assert.ok(view.root.editor);assert.equal([...drafts.values()][0].text,'未保存草稿');await view.onClose();
});
test('reading keeps common-language and diagram fences while query processors remain inert',async()=>{const {view,files,app}=setup();const text='```python\nprint(1)\n```\n\n```mermaid\nflowchart LR\n A-->B\n```\n\n> ```dataview\n> LIST\n> ```';app.vault.cachedRead=app.vault.read=async()=>text;await view.openRoot(files.A);assert.ok(app.markdown.includes('```python'));assert.ok(app.markdown.includes('```mermaid'));assert.ok(!app.markdown.includes('```dataview'));await view.onClose();});

test('saved drafts appear on their own card and restore in place without dropping expanded branches',async()=>{
 const {view,files,click}=setup();const draft={id:'recover',path:files.A.path,base:'B,C',text:'未保存的编辑'};let drafts=[draft];
 view.actions={discuss:async()=>{},drafts:()=>drafts,persistDraft:async d=>{drafts=[d];},discardDraft:async()=>{drafts=[];}};
 await view.openRoot(files.A);click(view.root,'B');await settle();const branch=view.root.children[0];
 const recover=view.root.section.querySelector('.carddesk-recovery button');assert.equal(recover.textContent,'恢复草稿');recover.click();await settle();
 assert.equal(view.root.editor.draft.text,'未保存的编辑');assert.equal(view.root.children[0],branch);assert.equal(view.root.section.querySelector('.carddesk-recovery'),null);
 await view.onClose();
});
test('missing card exposes its own relink action and restoration targets the requested branch',async()=>{
 const {view,files,click}=setup();const targets=[];view.actions={discuss:async()=>{},relink:id=>targets.push(id)};
 await view.openRoot(files.A);click(view.root,'B');await settle();const child=view.root.children[0];await view.fileChanged(files.B.path,'delete');
 const button=[...child.body.querySelectorAll('button')].find(b=>b.textContent==='重新关联');assert.ok(button);button.click();assert.deepEqual(targets,[String(child.state.id)]);
 await view.relink(String(child.state.id),files.D);assert.equal(child.file,files.D);assert.equal(child.body.querySelector('button'),null);assert.equal(view.count,2);await view.onClose();
});
