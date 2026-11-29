import {diagnostics} from './diagnostics';
import {App, Plugin, PluginSettingTab, Setting} from 'obsidian';
import {ChatSettings} from './chat-model';
import {safePath} from './protocol-validator';
import {AgentSecrets} from './agent-secrets';
import {ProviderAgent} from './api-agent';
import {apiBase,configuredRequest,defaultApiSettings,providerKind,validateProvider,ProviderKind} from './agent-provider';
export interface AdvancedTool {name:string;description:string;run:()=>void;}
export interface SettingsTools {diagnostics?:()=>void;installer?:()=>void;enabled:()=>boolean;saveEnabled:(v:boolean)=>Promise<void>;tools:AdvancedTool[];}
export class ChatSettingsTab extends PluginSettingTab {
 constructor(app:App,plugin:Plugin,private get:()=>ChatSettings,private save:(s:ChatSettings)=>Promise<void>,private tools?:SettingsTools,private services?:{secrets:AgentSecrets;agent:ProviderAgent}){super(app,plugin);}
 private testing:AbortController|null=null;
 hide(){this.testing?.abort();this.testing=null;}
 display():void {
  const el=this.containerEl;el.empty();el.createEl('h2',{text:'接页 Carddesk'});
  if(this.tools?.installer)new Setting(el).setName('多库安装与更新').setDesc('选择其他Vault，只更新接页程序，保留各库自己的配置和阅读数据。').addButton(b=>b.setButtonText('选择 Vault').onClick(()=>this.tools!.installer!()));
  if(this.tools?.diagnostics)new Setting(el).setName('诊断与故障报告').setDesc('按当前库保留最近500条脱敏记录；不含Key、材料正文、完整聊天或原始异常。报告导出到Carddesk/diagnostics，不会自动上传。').addButton(b=>b.setButtonText('导出故障报告').onClick(()=>this.tools!.diagnostics!()));
  el.createEl('h3',{text:'AI 服务'});
  el.createEl('p',{text:'配置后可用于聊天、拆卡和关联检查，无需安装 Codex。仅发送你确认的材料与对话；模型服务按其账户规则计费。'});
  const value:ChatSettings=JSON.parse(JSON.stringify(this.get()));value.api??=defaultApiSettings();
  const api=()=>value.api!;let cancel:HTMLButtonElement|undefined;let pendingKey='',remember=this.services?.secrets.persistent()??false,busy=false;
  const section=el.createDiv(),status=el.createEl('p');status.setAttribute('role','status');
  const run=async(work:()=>Promise<void>)=>{if(busy)return;busy=true;const controls=Array.from(el.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement>('input,button:not([data-carddesk-cancel]),select')).map(e=>({e,disabled:e.disabled}));for(const {e} of controls)e.disabled=true;try{await work();}catch(e){status.setText(String(e));}finally{busy=false;for(const {e,disabled} of controls)e.disabled=disabled;}};
  const validate=()=>{validateProvider(value,true);if(!safePath(value.cards))throw Error('卡片目录必须为安全的 Vault 相对路径');const old=this.get();if(providerKind(value)!=='codex'&&!pendingKey&&old.api?.keyRef&&old.api.keyRef===api().keyRef&&(providerKind(old)!==providerKind(value)||apiBase(old)!==apiBase(value)))throw Error('服务地址已改变，请重新输入该地址对应的 API Key；不会自动转发旧密钥');};
  const temporaryWork=async(work:(s:ChatSettings,signal:AbortSignal)=>Promise<void>)=>{validate();if(!this.services)throw Error('AI 服务尚未初始化');const draft:ChatSettings=JSON.parse(JSON.stringify(value));let ref='';try{if(pendingKey){ref=this.services.secrets.save(pendingKey,false);draft.api!.keyRef=ref;}if(!this.services.secrets.read(draft.api!.keyRef))throw Error('未找到 API Key，请重新输入');const controller=new AbortController();this.testing=controller;if(cancel)cancel.hidden=false;await work(draft,controller.signal);}finally{if(ref)this.services.secrets.clear(ref);this.testing=null;if(cancel)cancel.hidden=true;}};
  const temporary=(work:(s:ChatSettings,signal:AbortSignal)=>Promise<void>)=>{const run=()=>temporaryWork(work);return diagnostics(this.app)?.run({stage:'connection',phase:'validation'},run)??run();};
  const draw=()=>{section.empty();
   new Setting(section).setName('服务类型').addDropdown(d=>d.addOption('openai','OpenAI 官方 API').addOption('compatible','OpenAI 兼容接口').addOption('codex','本地 Codex（高级）').setValue(providerKind(value)).onChange(v=>{value.connection=v as ProviderKind;pendingKey='';api().keyRef='';draw();}));
   if(providerKind(value)==='codex'){
    section.createEl('p',{text:'兼容原有本机 Codex 调用，需要在终端安装并登录 CLI。'});
    new Setting(section).setName('Codex 可执行文件').addText(t=>t.setValue(value.codexPath).onChange(v=>value.codexPath=v.trim()));
    new Setting(section).setName('模型（可选）').addText(t=>t.setValue(value.model).onChange(v=>value.model=v.trim()));
   }else{
    const official=providerKind(value)==='openai';let hasKey=false;try{hasKey=!!this.services?.secrets.read(api().keyRef);}catch{}
    new Setting(section).setName('API 地址').setDesc(official?'使用 OpenAI 官方 Responses 接口。':'填写 Base URL，通常以 /v1 结尾；兼容 Chat Completions 协议。').addText(t=>{t.setValue(official?'https://api.openai.com/v1':api().baseUrl).onChange(v=>api().baseUrl=v.trim());t.inputEl.disabled=official;t.inputEl.setAttribute('aria-label','API 地址');});
    new Setting(section).setName('API Key').setDesc(hasKey?'已配置密钥；留空保留，输入新值可替换。':api().keyRef?'密钥不可用，请重新输入；仅本次使用的密钥在重启后失效。':'输入服务商的 API Key；不会写入插件 data.json。').addText(t=>{t.inputEl.type='password';t.inputEl.autocomplete='off';t.inputEl.setAttribute('aria-label','API Key');t.setValue(pendingKey).onChange(v=>pendingKey=v.trim());});
    new Setting(section).setName('记住密钥').setDesc(this.services?.secrets.persistent()?'使用当前库的 Obsidian 密钥存储。':'当前版本仅支持本次使用；重启需重新输入。Obsidian 1.11.4+ 可记住密钥。').addToggle(t=>{t.setValue(remember).onChange(v=>remember=v);t.setDisabled(!this.services?.secrets.persistent());});
    new Setting(section).setName('模型名称').setDesc('填写服务商提供的完整模型 ID；获取列表不可用时仍可手填。').addText(t=>t.setValue(value.model).onChange(v=>value.model=v.trim()));
    const choices=section.createDiv();
    new Setting(section).setName('模型列表（可选）').addButton(b=>b.setButtonText('获取模型列表').onClick(()=>{void run(async()=>{if(!this.services)throw Error('AI 服务未初始化');const draftModel=value.model;if(!value.model)value.model='model-list';try{await temporary(async(s,signal)=>{status.setText('正在获取模型列表…');const models=await this.services!.agent.models(s,signal);if(signal.aborted)return;choices.empty();new Setting(choices).setName('选择模型').addDropdown(d=>{d.addOption('','请选择');for(const m of models)d.addOption(m,m);d.onChange(v=>{if(v){value.model=v;draw();status.setText('已选择 '+v+'，请保存配置');}});});status.setText('已获取 '+models.length+' 个模型；也可手动填写。');});}finally{if(value.model==='model-list')value.model=draftModel;}});}));
    const advanced=section.createEl('details');advanced.createEl('summary',{text:'高级设置与图片识别'});
    new Setting(advanced).setName('网络代理').setDesc('默认读取环境变量及 macOS 系统代理；Windows/Linux 可用环境变量或手动代理。').addDropdown(d=>d.addOption('system','自动读取代理').addOption('direct','直连').addOption('custom','手动 HTTP/HTTPS 代理').setValue(api().proxyMode??'system').onChange(v=>api().proxyMode=v as 'system'|'direct'|'custom'));
    new Setting(advanced).setName('手动代理地址').setDesc('仅手动模式使用，例如 http://127.0.0.1:7890。不要填 API 地址；不支持代理账号密码、PAC 或 SOCKS。').addText(t=>t.setValue(api().proxyUrl??'').onChange(v=>api().proxyUrl=v.trim()));
    new Setting(advanced).setName('支持图片输入').setDesc('请确认模型支持图片。关闭时不发送图片；开启不代表已验证该模型。').addToggle(t=>t.setValue(api().images).onChange(v=>api().images=v));
    new Setting(advanced).setName('图片识别模型（可选）').setDesc('留空与聊天共用模型，使用同一 API 地址和 Key。').addText(t=>t.setValue(api().visionModel).onChange(v=>api().visionModel=v.trim()));
    new Setting(advanced).setName('超时（秒）').setDesc('10～600 秒；失败保留已保存进度，不自动重试。').addText(t=>t.setValue(String(api().timeoutMs/1000)).onChange(v=>api().timeoutMs=Number(v)*1000));
    new Setting(advanced).setName('默认最大输出 tokens').setDesc('256～32000，须在所选模型支持范围内；兼容接口可能有额外限制。').addText(t=>t.setValue(String(api().maxOutputTokens)).onChange(v=>api().maxOutputTokens=Number(v)));
    new Setting(advanced).setName('规划最大输出 tokens').setDesc('仅用于目录与卡片计划，默认8192，256～32000，须在模型支持范围内；额度包括模型推理消耗，更高上限可能增加费用。正文和聊天沿用默认输出预算。').addText(t=>t.setValue(String(api().planningMaxOutputTokens??8192)).onChange(v=>api().planningMaxOutputTokens=Number(v)));
    new Setting(section).setName('连接测试').setDesc('向当前地址发送固定短文本，不读取笔记；会产生一次 API 请求，不测试图片能力。').addButton(b=>b.setButtonText('测试连接').onClick(()=>{void run(()=>temporary(async(s,signal)=>{status.setText('正在测试…');await this.services!.agent.run(configuredRequest(s,{diagnostic:{stage:'connection'},prompt:'只回复 OK，不使用工具。',signal,onText:()=>{}}));if(!signal.aborted)status.setText('文本连接成功。图片能力需在导入时单独验证；请保存配置。');}));}));
    new Setting(section).setName('清除当前密钥').setDesc('清除本次内存或 Obsidian 中该引用的密钥，其他库保持独立。').addButton(b=>b.setButtonText('清除密钥').onClick(()=>{void run(async()=>{const ref=api().keyRef;if(ref)this.services?.secrets.clear(ref);api().keyRef='';pendingKey='';await this.save(value);draw();status.setText('密钥已清除；如需使用，请重新输入。');});}));
   }
   new Setting(section).setName('对话卡片目录').setDesc('Vault 相对目录；默认 Cards/Chat。').addText(t=>t.setValue(value.cards).onChange(v=>value.cards=v.trim()));
   new Setting(section).addButton(b=>b.setButtonText('保存配置').setCta().onClick(()=>{void run(async()=>{validate();let fresh='';try{if(providerKind(value)!=='codex'&&pendingKey){if(!this.services)throw Error('AI 服务未初始化');fresh=this.services.secrets.save(pendingKey,remember);api().keyRef=fresh;}if(providerKind(value)!=='codex'&&!this.services?.secrets.read(api().keyRef))throw Error('请输入 API Key');await this.save(JSON.parse(JSON.stringify(value)));pendingKey='';draw();status.setText('配置已保存'+(providerKind(value)!=='codex'&&!remember?'；密钥仅本次使用，重启后需重新输入。':'。'));}catch(e){if(fresh)this.services?.secrets.clear(fresh);throw e;}});}));
  };draw();cancel=el.createEl('button',{text:'停止连接测试/获取列表'});cancel.hidden=true;cancel.setAttribute('data-carddesk-cancel','true');cancel.onclick=()=>{this.testing?.abort();};
  el.createEl('p',{text:'聊天和阅读记录仍保存在各库自己的插件数据中。更换服务后，后续确认发送的内容会交给新服务；进行中的请求使用启动时配置。'});
  if(this.tools){
   el.createEl('h3',{text:'高级工具'});el.createEl('p',{text:'外部 Agent 协作和旧卡整理等低频操作集中在这里。常用阅读、拆卡和讨论入口保留在命令面板。'});
   new Setting(el).setName('显示高级快捷命令').setDesc('默认关闭。开启后显示保存/删除路径、打开聊天、外部 Agent 工具等兼容命令；旧快捷键的命令 ID 保留。草稿恢复和缺失关联仅在有需要时出现。').addToggle(t=>t.setValue(this.tools!.enabled()).onChange(async value=>{try{await this.tools!.saveEnabled(value);status.setText('命令显示设置已保存');}catch(e){t.setValue(this.tools!.enabled());status.setText('设置保存失败：'+String(e));}}));
   for(const tool of this.tools.tools)new Setting(el).setName(tool.name).setDesc(tool.description).addButton(b=>b.setButtonText('打开').onClick(()=>tool.run()));
  }
 }
}
