import {test} from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import * as http from 'node:http';
const out=await build({banner:{js:"import {createRequire} from 'node:module';const require=createRequire(process.cwd()+'/package.json');"},stdin:{contents:"export * from './src/diagnostics';export * from './src/agent-provider';export * from './src/api-agent';export * from './src/api-transport';export * from './src/agent-secrets';export * from './src/chat-model';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
const m=await import('data:text/javascript;base64,'+Buffer.from(out.outputFiles[0].text).toString('base64'));
const settings=(kind='compatible')=>({connection:kind,codexPath:'',model:'chat-model',cards:'Cards/Chat',api:{...m.defaultApiSettings(),baseUrl:'https://provider.example/v1',keyRef:'test-key',images:true,visionModel:'vision-model'}});
const event=v=>'data: '+JSON.stringify(v)+'\r\n\r\n';const response=(text='完整回答')=>({status:200,contentType:'application/json',text:JSON.stringify({choices:[{message:{content:text},finish_reason:'stop'}],usage:{prompt_tokens:5,completion_tokens:3}})});
const run=(agent,s=settings(),extra={})=>agent.run(m.configuredRequest(s,{prompt:'本地原创材料：渐进阅读需要保留来源。',signal:new AbortController().signal,onText:()=>{},...extra}));
const transport=(f)=>async input=>f(input);const secrets={read:()=> 'test-secret-do-not-log'};
test('compatible SSE preserves Chinese chunks, usage, roles and protocol without assuming JSON mode',async()=>{
 const texts=[];let metadata;const agent=new m.ApiAgent(secrets,transport(async r=>{assert.equal(r.url,'https://provider.example/v1/chat/completions');assert.equal(r.key,'test-secret-do-not-log');assert.equal(r.body.model,'chat-model');assert.equal(r.body.messages[0].role,'system');assert.equal(r.body.response_format,undefined);assert.ok(!JSON.stringify(r.body).includes(r.key));const wire=event({choices:[{index:0,delta:{content:'中文'}}]})+event({choices:[{delta:{content:'回答'},finish_reason:'stop'}]})+event({usage:{prompt_tokens:5,completion_tokens:2},choices:[]})+'data: [DONE]\r\n\r\n';for(let i=0;i<wire.length;i+=3)r.onChunk(wire.slice(i,i+3));return {status:200,contentType:'text/event-stream',text:wire};}));
 assert.equal(await run(agent,settings(),{onText:t=>texts.push(t),onMetadata:m=>metadata=m}),'中文回答');assert.deepEqual(texts,['中文','中文回答']);assert.equal(metadata.model,'chat-model');assert.deepEqual(metadata.usage,{inputTokens:5,outputTokens:2});
});
test('official Responses uses fixed endpoint, store false, vision content and completed event',async()=>{
 let metadata;const agent=new m.ApiAgent(secrets,transport(async r=>{assert.equal(r.url,'https://api.openai.com/v1/responses');assert.equal(r.body.store,false);assert.equal(r.body.model,'vision-model');assert.equal(r.body.input[0].content[1].type,'input_image');const wire=event({type:'response.output_text.delta',delta:'识别'})+event({type:'response.completed',response:{status:'completed',output:[{type:'message',content:[{type:'output_text',text:'识别'}]}],usage:{input_tokens:7,output_tokens:1}}});r.onChunk(wire);return {status:200,contentType:'text/event-stream',text:wire};}));assert.equal(await run(agent,settings('openai'),{images:['data:image/png;base64,YQ=='],onMetadata:v=>metadata=v}),'识别');assert.equal(metadata.endpoint,'https://api.openai.com/v1');assert.equal(metadata.usage.inputTokens,7);
});
test('compatible JSON fallback and official JSON fallback both validate completion',async()=>{
 assert.equal(await run(new m.ApiAgent(secrets,transport(()=>response()))),'完整回答');
 const o={status:200,contentType:'application/json',text:JSON.stringify({status:'completed',output:[{type:'message',content:[{type:'output_text',text:'官方'}]}]})};assert.equal(await run(new m.ApiAgent(secrets,transport(()=>o)),settings('openai')),'官方');
});
test('truncated, refused, tool outputs, malformed JSON and prematurely closed streams never become completed results',async()=>{
 const cases=[{...response(),text:'not-json'},response(''),{...response(),text:JSON.stringify({choices:[{message:{content:'半截'},finish_reason:'length'}]})},{...response(),text:JSON.stringify({choices:[{message:{content:'',tool_calls:[{}]},finish_reason:'tool_calls'}]})},{...response(),text:JSON.stringify({choices:[{message:{content:'',refusal:'no'},finish_reason:'stop'}]})}];for(const o of cases)await assert.rejects(run(new m.ApiAgent(secrets,transport(()=>o))));
 for(const v of [{choices:[{delta:{content:'半截'}}]},{choices:[{delta:{tool_calls:[{}]}}]},{choices:[{delta:{content:'半截'},finish_reason:'length'}]}])await assert.rejects(run(new m.ApiAgent(secrets,transport(r=>{r.onChunk(event(v));return {status:200,contentType:'text/event-stream',text:''};}))));
 for(const v of [{type:'response.failed',error:{message:'test-secret-do-not-log'}},{type:'response.incomplete'},{type:'response.output_item.added',item:{type:'function_call'}},{type:'response.refusal.delta'}])await assert.rejects(run(new m.ApiAgent(secrets,transport(r=>{r.onChunk(event(v));return {status:200,contentType:'text/event-stream',text:''};})),settings('openai')));
});
test('HTTP errors are actionable, sanitized and never automatically retried',async()=>{
 for(const [status,pattern]of [[401,/Key/],[403,/权限/],[402,/额度/],[404,/模型不存在/],[429,/受限/],[500,/服务暂时异常/],[400,/请求失败/]]){let calls=0;const agent=new m.ApiAgent(secrets,transport(()=>{calls++;return {status,contentType:'application/json',text:'{"error":{"message":"test-secret-do-not-log"}}'};}));await assert.rejects(run(agent),e=>pattern.test(e.message)&&!e.message.includes('test-secret'));assert.equal(calls,1);}
});
test('missing keys, disabled images, invalid images and aborted requests do not transmit material',async()=>{
 let calls=0;const agent=new m.ApiAgent({read:()=>''},transport(()=>{calls++;return response();}));await assert.rejects(run(agent),/API Key/);const s=settings();s.api.images=false;await assert.rejects(run(new m.ApiAgent(secrets,transport(()=>{calls++;return response();})),s,{images:['data:image/png;base64,YQ==']}),/图片/);await assert.rejects(run(new m.ApiAgent(secrets),settings(),{images:['https://private/image.png']}),/图片输入/);const c=new AbortController();c.abort();await assert.rejects(run(new m.ApiAgent(secrets),settings(),{signal:c.signal}),/已停止/);assert.equal(calls,0);
});
test('API address rejects credential-bearing URLs, remote HTTP and endpoint suffix mistakes',()=>{
 for(const baseUrl of ['http://provider.example/v1','https://user:password@example.com/v1','https://x/v1?api_key=secret','https://x/v1#key','file:///tmp/x','https://x/v1/chat/completions']){const s=settings();s.api.baseUrl=baseUrl;assert.throws(()=>m.validateProvider(s,true));}
 const s=settings();s.api.baseUrl='http://127.0.0.1:1234/v1/';assert.equal(m.apiBase(s),'http://127.0.0.1:1234/v1');
});
test('provider routing retains legacy Codex, freezes config snapshots and excludes key material from persistence',async()=>{
 let seen;const legacy=new m.ProviderAgent(new m.AgentSecrets({}),{run:async r=>{seen=r;return '旧回复';}});await run(legacy,{codexPath:'/local/codex',model:'legacy'});assert.equal(seen.executable,'/local/codex');
 const s=settings(),r=m.configuredRequest(s,{prompt:'p',signal:new AbortController().signal,onText:()=>{}});s.model='changed';s.api.baseUrl='https://other.example/v1';assert.equal(r.settings.model,'chat-model');assert.equal(r.settings.api.baseUrl,'https://provider.example/v1');
 const state=m.defaultAgentState();state.settings.api.apiKey='do-not-persist';assert.throws(()=>m.validateAgentState(state));const old={settings:{codexPath:'/old',model:'',cards:'Cards/Chat'},sessions:[],activeId:null};assert.deepEqual(m.validateAgentState(old),old);
});
test('memory-only keys are vault-instance scoped and cleared; host secrets persist by reference only',()=>{
 const a=new m.AgentSecrets({}),b=new m.AgentSecrets({});const ref=a.save('fake-key',false);assert.equal(a.read(ref),'fake-key');assert.equal(b.read(ref),'');assert.throws(()=>a.save('fake-key',true),/1.11.4/);a.dispose();assert.equal(a.read(ref),'');
 const saved=new Map(),app={secretStorage:{getSecret:r=>saved.get(r)??null,setSecret:(r,k)=>saved.set(r,k)}};const store=new m.AgentSecrets(app),persistent=store.save('fake-persistent',true);assert.ok(persistent.startsWith('carddesk-'));assert.equal(new m.AgentSecrets(app).read(persistent),'fake-persistent');store.clear(persistent);assert.equal(store.read(persistent),'');
});
test('model list does not need a generation model or send note contents and handles unsupported lists',async()=>{
 const s=settings();s.model='';let request;const a=new m.ApiAgent(secrets,transport(r=>{request=r;return {status:200,contentType:'application/json',text:'{"data":[{"id":"b"},{"id":"a"},{"id":"a"}]}' };}));assert.deepEqual(await a.models(s,new AbortController().signal),['a','b']);assert.equal(request.body,undefined);assert.match(request.url,/\/models$/);await assert.rejects(new m.ApiAgent(secrets,transport(()=>({status:200,contentType:'text/html',text:'login page'}))).models(s,new AbortController().signal),/JSON/);
});
async function server(t,handler){const requests=[];const s=http.createServer((req,res)=>{requests.push(req.url);handler(req,res);});await new Promise(r=>s.listen(0,'127.0.0.1',r));t.after(()=>{s.closeAllConnections();return new Promise(r=>s.close(r));});return {url:'http://127.0.0.1:'+s.address().port,requests};}
test('real HTTP transport handles split UTF-8 SSE, ignores renderer CORS and sends bearer only to chosen host',async t=>{
 const h=await server(t,(req,res)=>{assert.equal(req.headers.authorization,'Bearer test-secret-do-not-log');req.resume();req.on('end',()=>{res.writeHead(200,{'content-type':'text/event-stream'});const b=Buffer.from(event({choices:[{delta:{content:'中文回答'},finish_reason:'stop'}]})+'data: [DONE]\n\n');for(let i=0;i<b.length;i++)res.write(b.subarray(i,i+1));res.end();});});const s=settings();s.api.baseUrl=h.url+'/v1';assert.equal(await run(new m.ApiAgent(secrets),s),'中文回答');assert.deepEqual(h.requests,['/v1/chat/completions']);
});
test('real HTTP redirects never forward credentials; cancellation and deadlines close requests',async t=>{
 const h=await server(t,(req,res)=>{if(req.url==='/redirect'){res.writeHead(302,{location:'/target'});res.end();}else if(req.url==='/hang'){req.resume();}else{res.end('{}');}});
 await assert.rejects(m.apiTransport({url:h.url+'/redirect',key:'fake',signal:new AbortController().signal,timeoutMs:1000}),/重定向/);assert.deepEqual(h.requests,['/redirect']);
 await assert.rejects(m.apiTransport({url:h.url+'/hang',key:'fake',signal:new AbortController().signal,timeoutMs:20}),/超时/);const c=new AbortController();const pending=m.apiTransport({url:h.url+'/hang',key:'fake',signal:c.signal,timeoutMs:1000});c.abort();await assert.rejects(pending,/已停止/);
});
test('official stream mismatch is rejected and returned model IDs are recorded when available',async()=>{
 const wire=event({type:'response.output_text.delta',delta:'partial'})+event({type:'response.completed',response:{status:'completed',output:[{type:'message',content:[{type:'output_text',text:'different'}]}]}});await assert.rejects(run(new m.ApiAgent(secrets,transport(r=>{r.onChunk(wire);return {status:200,contentType:'text/event-stream',text:wire};})),settings('openai')),/不一致/);
 let metadata;const o=response();o.text=JSON.stringify({...JSON.parse(o.text),model:'resolved-model'});await run(new m.ApiAgent(secrets,transport(()=>o)),settings(),{onMetadata:v=>metadata=v});assert.equal(metadata.model,'resolved-model');
});


test('ProviderAgent diagnostic request preserves safe HTTP status and excludes credentials and response content',async()=>{
 let saved=null;const log=new m.Diagnostics({read:async()=>saved,write:async text=>saved=text});await log.load();const agent=new m.ProviderAgent(secrets,undefined,async input=>{input.onResponse?.(429);return {status:429,contentType:'application/json',text:'PRIVATE-CONTENT test-secret-do-not-log'};},log);await assert.rejects(run(agent,settings(),{diagnostic:{stage:'document-plan',batch:'b2'}}),/受限/);const e=(await log.report()).events[0];assert.equal(e.stage,'document-plan');assert.equal(e.batch,'b2');assert.equal(e.httpStatus,429);assert.equal(e.code,'rate_limit');assert.equal(e.phase,'request');assert.ok(!saved.includes('PRIVATE-CONTENT'));assert.ok(!saved.includes('test-secret-do-not-log'));assert.ok(!saved.includes('provider.example'));assert.ok(!saved.includes('本地原创材料'));
});


test('official incomplete reasons distinguish token exhaustion, filtering and unknown data without raw response retention',async()=>{
 for(const [reason,code]of [['max_output_tokens','truncated'],['content_filter','filtered'],['PRIVATE-REASON sk-private','incomplete']]){let saved=null;const log=new m.Diagnostics({read:async()=>null,write:async s=>saved=s});await log.load();const agent=new m.ProviderAgent(secrets,undefined,async r=>{r.onResponse?.(200);r.onChunk(event({type:'response.incomplete',response:{incomplete_details:{reason},output:[{private:'PRIVATE-BODY'}]}}));return {status:200,contentType:'text/event-stream',text:''};},log);await assert.rejects(run(agent,settings('openai'),{outputTokens:8192,diagnostic:{stage:'document-plan',batch:'b1-p1-s5'}}));const e=(await log.report()).events[0];assert.equal(e.code,code);assert.equal(e.outputTokenLimit,8192);assert.equal(e.incompleteReason,code==='incomplete'?'unknown':reason);assert.equal(e.batch,'b1-p1-s5');assert.ok(!saved.includes('PRIVATE'));assert.ok(!saved.includes('sk-private'));}
});
test('planning override uses an independent output budget while ordinary requests retain configured cap',async()=>{
 const s=settings();s.api.planningMaxOutputTokens=8192;const limits=[];const agent=new m.ApiAgent(secrets,async r=>{limits.push(r.body.max_tokens);return response();});await run(agent,s);await run(agent,s,{outputTokens:s.api.planningMaxOutputTokens});assert.deepEqual(limits,[4096,8192]);assert.equal(s.api.maxOutputTokens,4096);await assert.rejects(run(agent,s,{outputTokens:32001}),/256/);s.api.planningMaxOutputTokens=0;assert.throws(()=>m.validateProvider(s),/配置无效/);
});
test('non-stream incomplete and compatible length termination preserve precise safe reason',async()=>{
 const official=new m.ApiAgent(secrets,async()=>({status:200,contentType:'application/json',text:JSON.stringify({status:'incomplete',incomplete_details:{reason:'max_output_tokens'}})}));await assert.rejects(run(official,settings('openai')),e=>e.incompleteReason==='max_output_tokens'&&e.outputTokenLimit===4096);const compatible=new m.ApiAgent(secrets,async r=>{r.onChunk(event({choices:[{delta:{content:'partial'},finish_reason:'length'}]}));return {status:200,contentType:'text/event-stream',text:''};});await assert.rejects(run(compatible),e=>e.incompleteReason==='length');
});

test('review: compatible refusals are filtered rather than truncated in JSON and SSE',async()=>{
 const packets=[{kind:'json',value:{choices:[{message:{content:'',refusal:'policy'},finish_reason:'stop'}]}},{kind:'sse',value:{choices:[{delta:{refusal:'policy'}}]}}];
 for(const p of packets){const agent=new m.ApiAgent(secrets,transport(r=>{if(p.kind==='sse'){r.onChunk(event(p.value));return {status:200,contentType:'text/event-stream',text:''};}return {status:200,contentType:'application/json',text:JSON.stringify(p.value)};}));await assert.rejects(run(agent),error=>m.diagnosticCode(error)==='filtered');}
});

test('review: official refusals are typed and compatible tool results never look like truncation',async()=>{
 const refused={status:'completed',output:[{type:'message',content:[{type:'refusal',refusal:'policy'}]}]};await assert.rejects(run(new m.ApiAgent(secrets,transport(()=>({status:200,contentType:'application/json',text:JSON.stringify(refused)}))),settings('openai')),e=>m.diagnosticCode(e)==='filtered');
 const tool={choices:[{message:{content:'',tool_calls:[{}]},finish_reason:'tool_calls'}]};await assert.rejects(run(new m.ApiAgent(secrets,transport(()=>({status:200,contentType:'application/json',text:JSON.stringify(tool)})))),e=>m.diagnosticCode(e)!=='truncated'&&/未允许的工具/.test(e.message));
});

test('official and compatible chat receive open discussion instructions; subsequent material requests stay strict',async()=>{
 for(const kind of ['openai','compatible']){const seen=[],agent=new m.ApiAgent(secrets,transport(r=>{seen.push(kind==='openai'?r.body.instructions:r.body.messages[0].content);return kind==='openai'?{status:200,contentType:'application/json',text:JSON.stringify({status:'completed',output:[{type:'message',content:[{type:'output_text',text:'示例回答'}]}]})}:response();}));await run(agent,settings(kind),{purpose:'discussion'});await run(agent,settings(kind));assert.match(seen[0],/允许使用通用知识/);assert.match(seen[0],/补充知识与推测/);assert.match(seen[0],/不声称已查证外部来源/);assert.ok(!seen[0].includes('仅处理用户明确提供的材料'));assert.match(seen[1],/仅处理用户明确提供的材料/);assert.ok(!seen[1].includes('允许使用通用知识'));for(const s of seen)assert.match(s,/不执行工具、不访问文件、不改笔记/);}
});
