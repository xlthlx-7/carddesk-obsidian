import {App, Plugin, PluginSettingTab, Setting} from 'obsidian';
import {ChatSettings} from './chat-model';
import {safePath} from './protocol-validator';
export interface AdvancedTool {name:string;description:string;run:()=>void;}
export interface SettingsTools {installer?:()=>void;enabled:()=>boolean;saveEnabled:(v:boolean)=>Promise<void>;tools:AdvancedTool[];}
export class ChatSettingsTab extends PluginSettingTab {
 constructor(app:App,plugin:Plugin,private get:()=>ChatSettings,private save:(s:ChatSettings)=>Promise<void>,private tools?:SettingsTools){super(app,plugin);}
 display():void {
  const el=this.containerEl;el.empty();el.createEl('h2',{text:'接页 Carddesk'});
  if(this.tools?.installer)new Setting(el).setName('多库安装与更新').setDesc('选择其他Vault，只更新接页程序，保留各库自己的配置和阅读数据。').addButton(b=>b.setButtonText('选择 Vault').onClick(()=>this.tools!.installer!()));
  el.createEl('h3',{text:'Codex 聊天与拆卡'});
  el.createEl('p',{text:'先在终端安装并登录 Codex CLI。聊天会把你选中的笔记与历史对话发送给 Codex 的模型服务，不是离线模型。不会把整个 Vault 交给 Agent。'});
  const value={...this.get()};
  new Setting(el).setName('Codex 可执行文件').setDesc('绝对路径，不填命令参数。终端用 command -v codex 或 where codex 查找。').addText(t=>t.setValue(value.codexPath).onChange(v=>value.codexPath=v.trim()));
  new Setting(el).setName('模型（可选）').setDesc('留空使用 Codex 默认模型；不会读取用户 config.toml。').addText(t=>t.setValue(value.model).onChange(v=>value.model=v.trim()));
  new Setting(el).setName('对话卡片目录').setDesc('Vault 相对目录；默认 Cards/Chat。').addText(t=>t.setValue(value.cards).onChange(v=>value.cards=v.trim()));
  const status=el.createEl('p');
  new Setting(el).addButton(b=>b.setButtonText('保存配置').onClick(async()=>{try{if(!safePath(value.cards))throw Error('卡片目录必须为安全的 Vault 相对路径');await this.save(value);status.setText('配置已保存');}catch(e){status.setText('保存失败：'+String(e));}}));
  el.createEl('p',{text:'配置和聊天保存在插件 data.json，与阅读路径共用串行写入。升级前备份；降回 0.3.4 会忽略并在下次保存时移除聊天字段，因此回退前另行备份。'});
  if(this.tools){
   el.createEl('h3',{text:'高级工具'});el.createEl('p',{text:'外部 Agent 协作和旧卡整理等低频操作集中在这里。常用阅读、拆卡和讨论入口保留在命令面板。'});
   new Setting(el).setName('显示高级快捷命令').setDesc('默认关闭。开启后显示保存/删除路径、打开聊天、外部 Agent 工具等兼容命令；旧快捷键的命令 ID 保留。草稿恢复和缺失关联仅在有需要时出现。').addToggle(t=>t.setValue(this.tools!.enabled()).onChange(async value=>{try{await this.tools!.saveEnabled(value);status.setText('命令显示设置已保存');}catch(e){t.setValue(this.tools!.enabled());status.setText('设置保存失败：'+String(e));}}));
   for(const tool of this.tools.tools)new Setting(el).setName(tool.name).setDesc(tool.description).addButton(b=>b.setButtonText('打开').onClick(()=>tool.run()));
  }
 }
}
