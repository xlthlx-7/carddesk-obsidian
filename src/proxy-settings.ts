export interface ProxySettings {proxyMode?:'system'|'direct'|'custom';proxyUrl?:string;}
export function validateProxyUrl(value:string):string {
 let u:URL;try{u=new URL(value);}catch{throw Error('请填写有效的 HTTP/HTTPS 代理地址，例如 http://127.0.0.1:7890');}
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash||u.pathname!=='/')throw Error('代理只支持 HTTP/HTTPS 地址，不支持 SOCKS、账号密码、路径或查询参数');
 return u.href.replace(/\/$/,'');
}
function ipv4(value:string):number|undefined {const parts=value.split('.');if(parts.length!==4||parts.some(p=>!/^\d{1,3}$/.test(p)||Number(p)>255))return;return parts.reduce((n,p)=>(n*256+Number(p))>>>0,0);}
export function bypassProxy(url:string,rules:string):boolean {
 const u=new URL(url),host=u.hostname.toLowerCase(),port=u.port||(u.protocol==='https:'?'443':'80');
 return rules.split(/[\s,]+/).filter(Boolean).some(rule=>{if(rule==='*')return true;if(rule.includes('/')){const [ip,bits]=rule.split('/'),a=ipv4(host),b=ipv4(ip),n=Number(bits);if(a===undefined||b===undefined||!/^\d+$/.test(bits)||n<0||n>32)return false;const mask=n===0?0:(0xffffffff<<(32-n))>>>0;return (a&mask)===(b&mask);}
  let domain=rule.toLowerCase();const m=/^(.*):(\d+)$/.exec(domain);if(m){if(m[2]!==port)return false;domain=m[1];}domain=domain.replace(/^\*?\./,'');return host===domain||host.endsWith('.'+domain);
 });
}
export function proxyFor(url:string,settings:ProxySettings={},env:NodeJS.ProcessEnv=process.env,system=''):string {
 const u=new URL(url),mode=settings.proxyMode??'system';if(!['system','direct','custom'].includes(mode))throw Error('代理模式无效');if(mode==='direct')return '';
 // Local model servers and mock endpoints never leave loopback via a proxy.
 if(u.hostname==='localhost'||u.hostname==='[::1]'||u.hostname.startsWith('127.'))return '';
 if(mode==='custom')return validateProxyUrl(settings.proxyUrl??'');
 if(bypassProxy(url,env.no_proxy??env.NO_PROXY??''))return '';
 const configured=(u.protocol==='https:'?(env.https_proxy||env.HTTPS_PROXY):(env.http_proxy||env.HTTP_PROXY))||env.all_proxy||env.ALL_PROXY;if(configured)return validateProxyUrl(configured);
 const values=new Map<string,string>();for(const line of system.split(/\r?\n/)){const m=/^\s*(\w+)\s*:\s*(.*?)\s*$/.exec(line);if(m)values.set(m[1],m[2]);}
 const exceptions=/ExceptionsList\s*:\s*<array>\s*\{([\s\S]*?)\}/.exec(system)?.[1]?.split(/\r?\n/).map(line=>/^\s*\d+\s*:\s*(.*)$/.exec(line)?.[1]??'').join(',')??'';
 if(bypassProxy(url,exceptions))return '';
 const prefix=u.protocol==='https:'?'HTTPS':'HTTP';if(values.get(prefix+'Enable')==='1'){const host=values.get(prefix+'Proxy')??'',port=values.get(prefix+'Port')??'';if(!host||!/^[0-9]+$/.test(port))throw Error('系统代理配置无效，请在高级设置中填写手动代理');return validateProxyUrl('http://'+(host.includes(':')?'['+host+']':host)+':'+port);}
 if(values.get('ProxyAutoConfigEnable')==='1'||values.get('ProxyAutoDiscoveryEnable')==='1'||values.get('SOCKSEnable')==='1')throw Error('系统仅配置 PAC/SOCKS 代理；请在 AI 高级设置中填写 HTTP 代理地址');
 return '';
}
