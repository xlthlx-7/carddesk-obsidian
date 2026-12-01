import type {MaterialLocator} from './material-types';
export interface OriginalChapter {title:string;startLine:number;endLine:number;}
export interface PdfStructure {schemaVersion:1;parser:'docling';version:string;order:'native'|'single-column';assetHash:string;pageCount:number;text:string;locators:MaterialLocator[];chapters:OriginalChapter[];}
export interface PdfStructureInfo extends Omit<PdfStructure,'text'|'locators'> {}
export function validateStructure(s:PdfStructureInfo,text:string,locators:MaterialLocator[],hash:string){
 if(!s||s.schemaVersion!==1||s.parser!=='docling'||typeof s.version!=='string'||!/^\d+\.\d+\.\d+(?:[a-zA-Z0-9.+-]*)$/.test(s.version)||!['native','single-column'].includes(s.order)||s.assetHash!==hash||!Number.isInteger(s.pageCount)||s.pageCount<1||s.pageCount>5000||!Array.isArray(s.chapters)||!s.chapters.length||s.chapters.length>50||!text.trim()||text.length>1000000||!locators.length)throw Error('原书章节解析记录无效');
 const lines=text.split('\n');let end=0;
 for(const c of s.chapters){if(!c||typeof c.title!=='string'||!c.title.trim()||c.title.length>120||/[\[\]|\r\n\x00-\x1f]/.test(c.title)||!Number.isInteger(c.startLine)||!Number.isInteger(c.endLine)||c.startLine!==end+1||c.endLine<c.startLine||c.endLine>lines.length)throw Error('原书章节范围无效或不连续');end=c.endLine;}
 if(end!==lines.length)throw Error('原书章节没有覆盖全部快照');
 for(const l of locators){if(!Number.isInteger(l.startLine)||!Number.isInteger(l.endLine)||l.startLine<1||l.endLine<l.startLine||l.endLine>lines.length||l.method!=='text'||!l.elementId||!/^#\/texts\/\d+$/.test(l.elementId)||!Number.isInteger(l.page)||l.page!<1||l.page!>s.pageCount||!l.bbox||!Array.isArray(l.charspan)||l.charspan.length!==2||l.charspan.some(n=>!Number.isInteger(n)||n<0)||l.charspan[1]<l.charspan[0])throw Error('原文元素定位无效');const b=l.bbox;if([b.l,b.t,b.r,b.b,b.width,b.height].some(n=>!Number.isFinite(n))||b.width<=0||b.height<=0||b.l<0||b.t<0||b.r<b.l||b.b<b.t||b.r>b.width+.1||b.b>b.height+.1)throw Error('原文元素坐标无效');}
}
/** Preserve every textual element, including suspected headers. No model and no silent noise filtering. */
export function decodeDocling(raw:any,assetHash:string,order:'native'|'single-column'):PdfStructure {
 if(!raw||raw.schemaVersion!==1||!Array.isArray(raw.elements)||!raw.elements.length||raw.elements.length>4000)throw Error('Docling未返回有效文字元素或超过4000个，请缩小材料');
 const elements=raw.elements.map((it:any)=>{if(!it||typeof it.text!=='string'||!it.text.trim()||it.text.length>40000||typeof it.id!=='string'||!Array.isArray(it.prov)||!it.prov.length||it.prov.length>100)throw Error('Docling文字或来源无效');for(const p of it.prov)if(!p||!Array.isArray(p.charspan)||p.charspan.length!==2||p.charspan.some((n:number)=>!Number.isInteger(n)||n<0)||p.charspan[1]<p.charspan[0]||p.charspan[1]>Array.from(it.text).length)throw Error('Docling来源字符范围无效');return it;});
 if(!elements.some((it:any)=>it.label==='section_header'&&it.level===1))throw Error('Docling未识别到一级章节，请改用默认文字提取或核对PDF结构');
 if(new Set(elements.map((it:any)=>it.id)).size!==elements.length)throw Error('Docling元素身份重复');
 const coord=(it:any)=>{const p=it.prov[0];if(!p||!p.bbox)throw Error('Docling缺少来源坐标');return [p.page,p.bbox.t,p.bbox.l];};
 if(order==='single-column')elements.sort((a:any,b:any)=>{const x=coord(a),y=coord(b);return x[0]-y[0]||x[1]-y[1]||x[2]-y[2];});
 let text='',line=1;const locators:MaterialLocator[]=[],chapters:OriginalChapter[]=[];
 for(const it of elements){
  if(!chapters.length||it.label==='section_header'&&it.level===1){if(chapters.length)chapters[chapters.length-1].endLine=line-1;const title=it.label==='section_header'&&it.level===1?it.text.replace(/[\[\]|\r\n\x00-\x1f]/g,' ').trim().slice(0,120):'前置内容';chapters.push({title,startLine:line,endLine:line});}
  // A single blank line separates bounded source units; headings never share a unit across chapters.
  const cleaned=it.text.replace(/\r\n?/g,'\n').split('\n').flatMap((s:string)=>{const a=Array.from(s),out:string[]=[];for(let i=0;i<a.length;i+=1500)out.push(a.slice(i,i+1500).join(''));return out.length?out:[''];}).join('\n').trim();
  const endLine=line+cleaned.split('\n').length-1;
  for(const p of it.prov)locators.push({startLine:line,endLine,label:'PDF 第'+p.page+'页',method:'text',elementId:it.id,page:p.page,bbox:p.bbox,charspan:p.charspan});
  text+=cleaned+'\n\n';line=endLine+2;
 }
 text=text.trimEnd();chapters[chapters.length-1].endLine=text.split('\n').length;
 const result:PdfStructure={schemaVersion:1,parser:'docling',version:raw.version,order,assetHash,pageCount:raw.pageCount,text,locators,chapters};validateStructure(result,text,locators,assetHash);return result;
}
