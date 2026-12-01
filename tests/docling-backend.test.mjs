import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtemp,writeFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const out=await build({entryPoints:['src/docling-backend.ts'],bundle:true,write:false,platform:'node',format:'esm'});
const {runDocling}=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'));
const bytes=new TextEncoder().encode('original material').buffer;
async function fake(body,work){const dir=await mkdtemp(join(tmpdir(),'carddesk-parser-test-'));const python=join(dir,'python');try{await writeFile(python,'#!/usr/bin/env node\n'+body,{mode:0o700});return await work({python,order:'native'});}finally{await rm(dir,{recursive:true,force:true});}}
const skip=process.platform==='win32';
test('local parser rejects relative executables and stopped requests before spawning',async()=>{await assert.rejects(runDocling(bytes,{python:'python',order:'native'},new AbortController().signal),/绝对路径/);const c=new AbortController();c.abort();await assert.rejects(runDocling(bytes,{python:'/none/python',order:'native'},c.signal),/停止/);});
test('backend bounds output, discards stderr and isolates credentials from the selected PDF process',{skip},async()=>{
 process.env.CARDDESK_TEST_SECRET='do-not-inherit';try{await fake("process.stderr.write('private material');process.stdout.write(JSON.stringify({offline:process.env.HF_HUB_OFFLINE,secret:process.env.CARDDESK_TEST_SECRET,input:require('fs').readFileSync(process.argv.at(-1),'utf8')}));",async options=>{const result=await runDocling(bytes,options,new AbortController().signal);assert.equal(result.offline,'1');assert.equal(result.secret,undefined);assert.equal(result.input,'original material');});}finally{delete process.env.CARDDESK_TEST_SECRET;}
 await fake("process.stdout.write('x'.repeat(20000001));",options=>assert.rejects(runDocling(bytes,options,new AbortController().signal),/20MB/));
});
test('cancel and timeout wait for the local process to exit and clean its temporary PDF',{skip},async()=>{
 const before=(await readdir(tmpdir())).filter(n=>n.startsWith('carddesk-docling-')).sort();
 await fake("setInterval(()=>{},1000)",async options=>{const c=new AbortController();const timer=setTimeout(()=>c.abort(),100);try{await assert.rejects(runDocling(bytes,options,c.signal),/停止/);}finally{clearTimeout(timer);}await assert.rejects(runDocling(bytes,options,new AbortController().signal,100),/超时/);});
 assert.deepEqual((await readdir(tmpdir())).filter(n=>n.startsWith('carddesk-docling-')).sort(),before);
});
test('bad JSON, unavailable executables and parser failures have safe actionable errors',{skip},async()=>{
 await fake("process.stderr.write('PRIVATE CONTENT');process.exit(1)",options=>assert.rejects(runDocling(bytes,options,new AbortController().signal),error=>/依赖/.test(error.message)&&!error.message.includes('PRIVATE CONTENT')));
 await fake("process.stdout.write('not-json')",options=>assert.rejects(runDocling(bytes,options,new AbortController().signal),/结构数据无效/));
 await assert.rejects(runDocling(bytes,{python:'/no-such-python/carddesk',order:'native'},new AbortController().signal),/无法启动/);
});
