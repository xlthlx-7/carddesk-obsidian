import {test} from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';
const out=await build({entryPoints:['src/diagnostics.ts'],bundle:true,write:false,format:'esm',platform:'node'});const m=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'));
const setup=async(raw=null)=>{let saved=raw,warnings=0;const log=new m.Diagnostics({read:async()=>saved,write:async text=>saved=text},()=>warnings++);await log.load();return {log,raw:()=>saved,warnings:()=>warnings};};
test('diagnostic allowlist discards arbitrary strings even inside imported journal fields',async()=>{
 const s=await setup();const privateText='PRIVATE sk-test-secret 原文正文 聊天全文';await s.log.record({stage:privateText,phase:privateText,batch:privateText,taskId:privateText,provider:privateText,model:privateText,error:privateText,code:privateText,prompt:privateText,status:'error',reason:privateText,recovery:privateText});assert.ok(!s.raw().includes(privateText));const round=await setup(s.raw());assert.deepEqual((await round.log.report()).events,(await s.log.report()).events);
});
test('failure classification stores only fixed reason and recovery, preserving thrown object identity',async()=>{
 const s=await setup();const error=new SyntaxError('Unexpected token PRIVATE-BOOK API Key sk-test');await assert.rejects(s.log.run({stage:'document-plan',phase:'validation',batch:'b3'},async()=>{throw error;}),e=>e===error);const event=(await s.log.report()).events[0];assert.equal(event.code,'json');assert.equal(event.batch,'b3');assert.equal(event.stage,'document-plan');assert.ok(event.recovery);assert.ok(!s.raw().includes('PRIVATE'));
});
test('log write failure is non-blocking and export explicitly includes memory-only events',async()=>{
 let warnings=0;const log=new m.Diagnostics({read:async()=>null,write:async()=>{throw Error('disk PRIVATE');}},()=>warnings++);await log.load();assert.equal(await log.run({stage:'chat'},async()=>42),42);assert.equal(await log.run({stage:'chat'},async()=>43),43);const report=await log.report();assert.equal(report.storage,'write-failed-memory-included');assert.equal(report.events.length,2);assert.equal(warnings,1);assert.ok(!JSON.stringify(report).includes('PRIVATE'));
});
test('corrupt journal is preserved, not overwritten, and new events remain exportable',async()=>{
 let writes=0;const log=new m.Diagnostics({read:async()=>'{PRIVATE broken',write:async()=>writes++});await log.load();await log.record({stage:'chat',status:'error',code:'unknown'});assert.equal(writes,0);assert.equal((await log.report()).storage,'unreadable-existing-journal');assert.equal((await log.report()).events.length,1);assert.ok(!JSON.stringify(await log.report()).includes('PRIVATE broken'));
});
test('serialized writes retain only latest 500 records in durable chronological order',async()=>{
 const s=await setup();await Promise.all(Array.from({length:510},(_,i)=>s.log.record({stage:'task-generate',batch:'group-'+(i+1),status:'complete'})));const report=await s.log.report();assert.equal(report.events.length,500);assert.equal(report.events[0].batch,'group-11');assert.equal(report.events.at(-1).batch,'group-510');assert.ok(s.raw().length<1000000);
});
test('report export creates unique local files and never reads task or conversation files',async()=>{
 const files=new Map(),dirs=new Set();const app={vault:{adapter:{exists:async p=>files.has(p)||dirs.has(p),read:async p=>{assert.equal(p,'plugin/diagnostics.json');return files.get(p);},write:async(p,t)=>files.set(p,t)},createFolder:async p=>dirs.add(p),create:async(p,t)=>{assert.ok(!files.has(p));files.set(p,t);}}};const log=await m.installDiagnostics(app,'plugin/diagnostics.json',()=>{});await log.record({stage:'material-recognize',batch:'page-12',status:'error',code:'timeout'});const a=await m.exportDiagnostics(app),b=await m.exportDiagnostics(app);assert.notEqual(a,b);assert.ok(a.startsWith('Carddesk/diagnostics/report-'));const report=JSON.parse(files.get(a));assert.equal(report.events[0].batch,'page-12');assert.equal(report.events[0].code,'timeout');
});
test('known causes distinguish capacity, coverage, invalid links, storage and cancellation',()=>{
 for(const [message,code]of [['已停止','stopped'],['API Key 无效','auth'],['API 额度不足','quota'],['API 请求受限','rate_limit'],['API 响应超时','timeout'],['TLS证书失败','network'],['API 输出被截断','truncated'],['API 流式连接提前结束','truncated'],['目录无权限 EACCES','storage'],['本批上下文超过字符','context'],['来源覆盖遗漏','coverage'],['关联目标无效','links'],['卡片数量不符','identity'],['ENOSPC','storage']])assert.equal(m.diagnosticCode(Error(message),'validation'),code);
});


test('plan detail allowlist keeps numeric counters and safe enums while dropping arbitrary values',async()=>{
 const s=await setup();await s.log.record({stage:'task-plan',status:'error',code:'plan_empty',themeIndex:2,actualCount:0,limit:30,fieldState:'empty',valueType:'object'});const first=(await s.log.report()).events[0];assert.equal(first.themeIndex,2);assert.equal(first.actualCount,0);assert.equal(first.fieldState,'empty');await s.log.record({stage:'task-plan',status:'error',themeIndex:'PRIVATE',actualCount:Infinity,limit:-1,fieldState:'PRIVATE',valueType:'PRIVATE'});const second=(await s.log.report()).events[1];assert.equal(second.themeIndex,undefined);assert.equal(second.fieldState,undefined);assert.ok(!s.raw().includes('PRIVATE'));
});
