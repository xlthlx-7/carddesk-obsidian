interface HostSecrets {getSecret(id:string):string|null;setSecret(id:string,value:string):void;}
/** Never write API keys into Vault/plugin JSON. Old hosts keep only in-memory values. */
export class AgentSecrets {
 private memory=new Map<string,string>();
 constructor(private app:unknown){}
 private host():HostSecrets|undefined {const v=(this.app as {secretStorage?:HostSecrets})?.secretStorage;return v&&typeof v.getSecret==='function'&&typeof v.setSecret==='function'?v:undefined;}
 persistent(){return !!this.host();}
 read(ref:string){if(!ref)return '';try{return this.memory.get(ref)??this.host()?.getSecret(ref)??'';}catch{throw Error('无法读取 API 密钥，请重新配置');}}
 save(key:string,remember:boolean):string {if(!key.trim()||key.length>2000||/[\s\x00-\x1f]/.test(key))throw Error('API Key 无效，请检查是否包含空格或换行');const ref='carddesk-'+crypto.randomUUID();if(remember){const host=this.host();if(!host)throw Error('当前 Obsidian 不支持密钥存储，请升级到 1.11.4+ 或仅本次使用');try{host.setSecret(ref,key);}catch{throw Error('密钥保存失败，配置未替换');}}else this.memory.set(ref,key);return ref;}
 clear(ref:string){if(this.memory.delete(ref))return;if(this.host()){try{this.host()!.setSecret(ref,'');}catch{throw Error('密钥清除失败，请在 Obsidian 密钥设置中核对');}}}
 dispose(){this.memory.clear();}
}
