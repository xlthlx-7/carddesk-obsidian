import {unzipSync, strFromU8} from 'fflate';
export interface DocumentBlock {label:string;text:string;}
const all=(node:Document|Element,name:string)=>Array.from(node.getElementsByTagNameNS('*',name));
const content=(node:Element,name='t')=>all(node,name).map(n=>n.textContent??'').join('');
function xml(text:string):Document {if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('不支持包含DTD/实体定义的文档');const doc=new DOMParser().parseFromString(text,'application/xml');if(doc.getElementsByTagName('parsererror').length)throw Error('文档XML损坏');return doc;}
function archive(data:ArrayBuffer):Record<string,Uint8Array>{let size=0,entries=0;const files=unzipSync(new Uint8Array(data),{filter:file=>{if(++entries>5000)throw Error('文档压缩包条目超过5000');const wanted=/^(word\/document\.xml|ppt\/(slides\/slide\d+\.xml|presentation\.xml|_rels\/presentation\.xml\.rels)|xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet\d+\.xml))$/.test(file.name);if(wanted){size+=file.originalSize;if(file.originalSize>5000000||size>20000000)throw Error('文档展开内容过大，请拆分文件');}return wanted;}});for(const value of Object.values(files))if(value.length>5000000)throw Error('文档展开条目过大');return files;}
export function documentBlocks(data:ArrayBuffer,extension:string):{blocks:DocumentBlock[];warnings:string[]}{
 const files=archive(data),blocks:DocumentBlock[]=[],warnings:string[]=[];
 const read=(path:string)=>{if(!files[path])throw Error('文档缺少 '+path);return xml(strFromU8(files[path]));};
 if(extension==='docx'){
  const doc=read('word/document.xml'),body=all(doc,'body')[0];if(!body)throw Error('Word正文不存在');let i=0;
  for(const child of Array.from(body.children)){
   let text='';if(child.localName==='p')text=content(child);else if(child.localName==='tbl')text=all(child,'tr').map(row=>Array.from(row.children).filter(n=>n.localName==='tc').map(cell=>all(cell,'p').map(p=>content(p)).join(' / ')).join(' | ')).join('\n');
   if(text.trim())blocks.push({label:'Word 正文块 '+(++i)+(child.localName==='tbl'?'（表格）':''),text});
  }warnings.push('Word按正文段落/表格块定位，不伪造页码；页眉页脚、批注、修订和内嵌图片未完整导入。');
 }else if(extension==='pptx'){
  const presentation=read('ppt/presentation.xml'),relationships=read('ppt/_rels/presentation.xml.rels'),targets=new Map(all(relationships,'Relationship').filter(r=>r.getAttribute('TargetMode')!=='External').map(r=>[r.getAttribute('Id'),r.getAttribute('Target')??'']));
  const paths=all(presentation,'sldId').map(slide=>{const id=slide.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id')??slide.getAttribute('r:id'),target=targets.get(id)??'',path=target.startsWith('/ppt/')?target.slice(1):'ppt/'+target.replace(/^\.\//,'');if(!/^ppt\/slides\/slide\d+\.xml$/.test(path))throw Error('异常幻灯片关系路径');return path;});
  for(const [i,path] of paths.entries()){const doc=read(path);blocks.push({label:'幻灯片 '+(i+1),text:all(doc,'p').map(p=>content(p)).filter(Boolean).join('\n')});}warnings.push('幻灯片提取文字与表格文本；动画、备注、内嵌图片和视觉排版未识别，可转PDF后按页识别。');
 }else if(extension==='xlsx'){
  const shared=files['xl/sharedStrings.xml']?all(read('xl/sharedStrings.xml'),'si').map(si=>content(si)):[],book=read('xl/workbook.xml'),rels=read('xl/_rels/workbook.xml.rels');
  const targets=new Map(all(rels,'Relationship').filter(r=>r.getAttribute('TargetMode')!=='External').map(r=>[r.getAttribute('Id'),r.getAttribute('Target')??'']));
  for(const sheet of all(book,'sheet')){const id=sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id')??sheet.getAttribute('r:id'),target=targets.get(id)??'';let path=target.startsWith('/xl/')?target.slice(1):target.startsWith('xl/')?target:'xl/'+target.replace(/^\.\//,'');if(!/^xl\/worksheets\/sheet\d+\.xml$/.test(path))throw Error('不支持外部或异常工作表路径');const doc=read(path);const rows=all(doc,'row');if(rows.length>5000)throw Error('工作表超过5000行，请导出所需范围');
   const text=rows.map(row=>all(row,'c').map(cell=>{const type=cell.getAttribute('t'),value=all(cell,'v')[0]?.textContent??'';let display=type==='s'?(shared[Number(value)]??''):type==='inlineStr'?content(cell):type==='b'?(value==='1'?'TRUE':'FALSE'):value;if(all(cell,'f').length)display=display?'[公式缓存] '+display:'[公式，无缓存值]';return (cell.getAttribute('r')??'')+': '+display;}).join(' | ')).join('\n');blocks.push({label:'工作表 '+(sheet.getAttribute('name')??blocks.length+1),text});}
  warnings.push('表格保留单元格坐标与值；公式只读缓存，不计算、不执行宏，图表/图片未导入，日期可能为原始序列值。');
 }else throw Error('不支持该Office格式');
 if(!blocks.length)throw Error('未找到可导入正文，可能是扫描图片或文件格式不符');if(blocks.length>5000)throw Error('文档块超过5000，请拆分');return {blocks,warnings};
}
export function htmlText(source:string):string {
 const template=document.createElement('template');template.innerHTML=source;for(const node of Array.from(template.content.querySelectorAll('script,style,iframe,object,embed,img,link,meta,svg,video,audio')))node.remove();
 const walk=(node:Node):string=>{if(node.nodeType===3)return node.textContent??'';if(!(node instanceof Element)&&node.nodeType!==11)return '';const tag=node instanceof Element?node.tagName.toLowerCase():'';const text=Array.from(node.childNodes).map(walk).join('');return ['p','div','section','article','h1','h2','h3','h4','li','tr','br'].includes(tag)?text+'\n':['td','th'].includes(tag)?text+' | ':text;};
 return walk(template.content).replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}
