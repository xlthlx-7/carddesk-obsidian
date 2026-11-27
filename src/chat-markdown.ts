import MarkdownIt from 'markdown-it';

const parser=new MarkdownIt({html:false,linkify:false,typographer:false,maxNesting:100});
const languages=new Map<string,string>();
for(const group of [
 'javascript js','typescript ts','jsx','tsx','python py','java','c','cpp c++','csharp cs c#',
 'rust rs','go golang','ruby rb','php','swift','kotlin kt','scala','dart','lua','perl',
 'bash shell sh zsh','powershell ps1','sql','json','jsonc','yaml yml','toml','ini',
 'html','xml','css','scss','less','dockerfile docker','makefile make','cmake',
 'r','graphql','protobuf proto','diff','markdown md','latex tex','text txt plaintext'
]){const [canonical,...aliases]=group.split(' ');for(const name of [canonical,...aliases])languages.set(name,canonical);}

/** Keep the host's strict defaults; diagram-provided configuration and active resources stay source text. */
function safeMermaid(source:string):boolean {
 const text=source.replace(/<br\s*\/?\s*>/gi,'');
 return source.length<=12000&&!/%%\s*\{|^\s*---(?:\r?\n|$)/.test(text)
  &&!/<\/?[a-z!]|&#|(?:&|#)(?:lt|gt|amp|colon|tab|newline);|#(?:0*60|x0*3c);|!\s*\[|\b(?:click|callback)\b|(?:^|[;\n])\s*links?\b|\b(?:https?|file|data|javascript|obsidian):|\/\/|\b(?:img|image|bgImage|backgroundImage|sprite)\s*[:=]|url\s*\(|@import/i.test(text)
  &&!( /\b(?:style|classDef|linkStyle)\b/i.test(text)&&text.includes('\\'));
}

function codeBlocks(text:string):{lines:string[];protectedLines:Set<number>}{
 const lines=text.split('\n'),protectedLines=new Set<number>();
 // Markdown tokens handle quoted/list-nested and long fences without treating code examples as live blocks.
 for(const token of parser.parse(text,{})){
  if(!['fence','code_block'].includes(token.type)||!token.map)continue;
  for(let line=token.map[0];line<token.map[1];line++)protectedLines.add(line);
  if(token.type!=='fence')continue;
  const info=token.info.trim().split(/\s+/)[0].toLowerCase();
  const language=info==='mermaid'?(safeMermaid(token.content)?'mermaid':''):languages.get(info)??'';
  const start=token.map[0],marker=lines[start].indexOf(token.markup);
  if(marker<0)continue;
  lines[start]=lines[start].slice(0,marker)+token.markup+language+(lines[start].endsWith('\r')?'\r':'');
 }
 // If nesting exceeds the parser limit, discard info strings on remaining fence-like container lines.
 for(let line=0;line<lines.length;line++){
  if(protectedLines.has(line))continue;let index=0;
  while(index<lines[line].length){while(/[ \t]/.test(lines[line][index]??'!'))index++;if(lines[line][index]==='>'){index++;continue;}const list=lines[line].slice(index).match(/^(?:[-+*]|\d{1,9}[.)])[ \t]+/);if(list){index+=list[0].length;continue;}break;}
  const marker=lines[line].slice(index).match(/^(?:`{3,}|~{3,})/);if(marker)lines[line]=lines[line].slice(0,index)+marker[0]+(lines[line].endsWith('\r')?'\r':'');
 }
 return {lines,protectedLines};
}

/** Reading policy only: preserve the note and its normal rendering, restrict executable code processors. */
export function codeBlockMarkdown(text:string):string {return codeBlocks(text).lines.join('\n');}

/** AI output policy: allow inert language highlighting and restricted Mermaid, neutralize HTML/embeds outside code. */
export function displayMarkdown(text:string):string {
 const {lines,protectedLines}=codeBlocks(text);
 return lines.map((line,index)=>protectedLines.has(index)?line:line.split(/(`+[^`]*`+)/g).map((part,i)=>i%2?part:part.replace(/</g,'&lt;').replace(/!\s*(?=\[)/g,'')).join('')).join('\n');
}

/** Frozen pre-whitelist packages are compared with their original transform, never regenerated in place. */
export function legacyDisplayMarkdown(text:string):string {
 let fence:{char:string;length:number}|null=null;
 return text.split('\n').map(line=>{
  const marker=line.match(/^\s{0,3}(`{3,}|~{3,})/);
  if(marker){const run=marker[1];if(!fence){fence={char:run[0],length:run.length};return line.slice(0,marker[0].length);}else if(run[0]===fence.char&&run.length>=fence.length&&line.slice(marker[0].length).trim()==='')fence=null;return line;}
  if(fence)return line;
  return line.split(/(`+[^`]*`+)/g).map((part,i)=>i%2?part:part.replace(/</g,'&lt;').replace(/!\s*(?=\[)/g,'')).join('');
 }).join('\n');
}
