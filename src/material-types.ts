import {AgentMetadata,validateMetadata} from './agent-provider';
import {safePath} from './protocol-validator';
export const MATERIAL_EXTENSIONS=['md','txt','pdf','png','jpg','jpeg','webp','docx','pptx','xlsx','html','htm','csv','json'];
export const supportedMaterial=(extension:string)=>MATERIAL_EXTENSIONS.includes(extension.toLowerCase());
export interface MaterialPage {provider?:AgentMetadata;index:number;label:string;text:string;method:'text'|'vision'|'empty';needsVision:boolean;selected:boolean;warnings:string[];}
export interface MaterialLocator {startLine:number;endLine:number;label:string;method:'text'|'vision';}
export interface MaterialProvenance {id:string;name:string;format:string;assetPath:string;assetHash:string;selection:string;locators:MaterialLocator[];edited?:boolean;}
export interface MaterialRecord {schemaVersion:1;id:string;name:string;extension:string;originalPath:string;assetPath:string;assetHash:string;pageCount:number;from:number;to:number;pages:MaterialPage[];warnings:string[];updatedAt:string;}
export function validateProvenance(value:MaterialProvenance,text:string):void {
 const p=value;if(!p||!/^[a-zA-Z0-9-]{1,80}$/.test(p.id)||!supportedMaterial(p.format)||p.assetPath!=='Sources/Carddesk/imports/'+p.id+'/original.'+p.format||!safePath(p.assetPath)||!/^[a-f0-9]{64}$/.test(p.assetHash)||typeof p.name!=='string'||p.name.length>300||typeof p.selection!=='string'||p.selection.length>500||!Array.isArray(p.locators)||p.locators.length>60||(p.edited!==undefined&&typeof p.edited!=='boolean'))throw Error('导入来源记录无效');
 const count=text.split('\n').length;for(const l of p.locators)if(!l||!Number.isInteger(l.startLine)||!Number.isInteger(l.endLine)||l.startLine<1||l.endLine<l.startLine||l.endLine>count||typeof l.label!=='string'||l.label.length>200||!['text','vision'].includes(l.method))throw Error('导入页码/段落定位无效');
}
export function validateMaterial(raw:unknown):MaterialRecord {
 const r=raw as MaterialRecord;if(!r||r.schemaVersion!==1||!supportedMaterial(r.extension)||!/^[a-zA-Z0-9-]{1,80}$/.test(r.id)||r.assetPath!=='Sources/Carddesk/imports/'+r.id+'/original.'+r.extension||!safePath(r.assetPath)||!/^[a-f0-9]{64}$/.test(r.assetHash)||typeof r.name!=='string'||!r.name.trim()||r.name.length>300||typeof r.originalPath!=='string'||r.originalPath.length>1000||!Number.isInteger(r.pageCount)||r.pageCount<1||r.pageCount>5000||!Number.isInteger(r.from)||!Number.isInteger(r.to)||r.from<1||r.to<r.from||r.to>r.pageCount||r.to-r.from>=60||!Array.isArray(r.pages)||r.pages.length>60||!Array.isArray(r.warnings)||r.warnings.length>100||typeof r.updatedAt!=='string')throw Error('文件导入记录或范围无效');
 const ids=new Set<number>();for(const p of r.pages){if(!p||ids.has(p.index)||!Number.isInteger(p.index)||p.index<r.from||p.index>r.to||typeof p.label!=='string'||p.label.length>200||typeof p.text!=='string'||p.text.length>40000||!['text','vision','empty'].includes(p.method)||typeof p.needsVision!=='boolean'||typeof p.selected!=='boolean'||!Array.isArray(p.warnings)||p.warnings.length>20)throw Error('导入页面记录无效');ids.add(p.index);if(p.provider)validateMetadata(p.provider);for(const w of p.warnings)if(typeof w!=='string'||w.length>1000)throw Error('页面识别提示无效');}
 for(const w of r.warnings)if(typeof w!=='string'||w.length>1000)throw Error('导入提示无效');if(JSON.stringify(r).length>2000000)throw Error('导入记录超过2MB，请缩小范围');return JSON.parse(JSON.stringify(r));
}
