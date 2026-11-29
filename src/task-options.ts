import type {SourceUnit, TaskCard} from './card-task-model';
export interface TaskPreferences {
 mode:'explain'|'excerpt'|'outline';
 granularity:'chapter'|'topic'|'concept';
 scope:'all'|'focus';
 keepExamples:boolean;
 keepReasoning:boolean;
}
export interface ExcludedUnit {unitId:number;reason:string;kind?:'noise'|'content'|'uncertain'|'outline-detail';approved?:boolean;}
export interface QuoteRange {startLine:number;endLine:number;}
export const defaultPreferences=():TaskPreferences=>({mode:'explain',granularity:'topic',scope:'all',keepExamples:true,keepReasoning:true});
export function validatePreferences(raw:unknown):TaskPreferences {
 const p=raw as TaskPreferences;
 if(!p||!['explain','excerpt','outline'].includes(p.mode)||!['chapter','topic','concept'].includes(p.granularity)||!['all','focus'].includes(p.scope)||typeof p.keepExamples!=='boolean'||typeof p.keepReasoning!=='boolean')throw Error('整理方式无效');
 return {mode:p.mode,granularity:p.granularity,scope:p.scope,keepExamples:p.keepExamples,keepReasoning:p.keepReasoning};
}
export const preferenceLabels={mode:{explain:'解释卡片',excerpt:'原文摘录',outline:'只要大纲'},granularity:{chapter:'按章节（粗）',topic:'按主题（中）',concept:'按知识点（细）'},scope:{all:'覆盖全文',focus:'围绕指定问题'}};
export function preferencesSummary(p:TaskPreferences):string {return [preferenceLabels.mode[p.mode],preferenceLabels.granularity[p.granularity],preferenceLabels.scope[p.scope],p.keepExamples?'保留案例':'省略案例',p.keepReasoning?'保留论证':'只保留结论与必要前提'].join(' · ');}
export function preferencesPrompt(p:TaskPreferences):string {
 const granularity={chapter:'按材料已有章节或大的论点分组，一卡保留完整论述，不为了缩短而拆散论证；没有章节时不虚构章节。',topic:'按相对独立的主题分组，同一主题的解释、条件与必要例子放在一起。',concept:'按独立知识点细分，一卡回答一个具体问题，避免把互不依赖的知识点塞在一起。'}[p.granularity];
 const mode={explain:'输出解释卡片，可忠实转述，不编造事实。单卡建议'+({chapter:'600～1500',topic:'200～600',concept:'100～300'}[p.granularity])+'字，最多4000字符。',excerpt:'原文摘录模式：只选择原文快照中的连续行号，程序直接取原文，不由模型重写引文。每卡quotes最多12段，说明body可为空，说明与摘录合计最多4000字符。选取足够上下文，避免断章取义；不承诺摘录全文。',outline:'只要大纲：每主题恰好1张纲要卡。正文仅列层级要点、关键观点及关系，不写完整解释，建议80～250字、最多1000字符。'}[p.mode];
 return mode+'\n模型编写的正文与摘录说明不写处理策略、片段编号、覆盖检查或取舍说明；这些由任务核对区展示。引用本身保持快照内容。\n颗粒度：'+granularity+'\n'+(p.keepExamples?(p.mode==='outline'?'案例只列名称与用途，不展开。':'保留与主题相关的关键案例及必要条件。'):'省略案例与类比，不为凑字数补例子。')+'\n'+(p.keepReasoning?(p.mode==='outline'?'论证只列关键推导关系，不逐段展开。':'保留原文的关键论证过程、推导步骤和边界。'):'省略详细推导，只保留结论、必要前提与边界。')+'\n'+(p.scope==='all'?'处理整份材料：每个片段必须恰好归入主题或excludedUnits，重要内容不能静默遗漏。excludedUnits必须是数组；每项{unitId,reason,kind}，kind只能noise（页码/重复页眉页脚等排版噪声）、content（实质内容取舍）、uncertain（无法判断）、outline-detail（大纲不展开的细节）。不确定时保留，不能仅为减少卡数将内容称作噪声。程序只自动过滤可确定的纯页码，其他略过需用户核对；不要返回approved字段。'+(p.mode==='outline'?'大纲覆盖章节和核心主题，同一纲要可依据多个片段；不要求逐段复述，不为每段生成一张卡。':'多个相关片段可共同支撑一张卡，不要求每段一张。'):'只围绕指定问题选择相关原文片段；在结构阶段逐项列出不相关片段及略过理由，不得静默遗漏或猜测答案。');
}
export function validateQuotes(raw:unknown,unitIds:number[],units:SourceUnit[],source:string):QuoteRange[] {
 if(!Array.isArray(raw)||!raw.length||raw.length>12)throw Error('原文摘录需为1～12段行号范围');
 const lines=source.split('\n'),selected=units.filter(u=>unitIds.includes(u.id));let previous=0;
 const ranges=raw.map((range:QuoteRange)=>{
  if(!range||!Number.isInteger(range.startLine)||!Number.isInteger(range.endLine)||range.startLine<1||range.endLine<range.startLine||range.endLine>lines.length||range.startLine<=previous)throw Error('摘录行号越界、重叠或顺序无效');
  for(let line=range.startLine;line<=range.endLine;line++)if(!selected.some(u=>line>=u.startLine&&line<=u.endLine))throw Error('摘录超出本卡依据的来源片段');
  if(!lines.slice(range.startLine-1,range.endLine).join('\n').trim())throw Error('摘录不能只有空白');previous=range.endLine;return {startLine:range.startLine,endLine:range.endLine};
 });
 if(selected.some(u=>!ranges.some(r=>r.startLine<=u.endLine&&r.endLine>=u.startLine&&lines.slice(Math.max(u.startLine,r.startLine)-1,Math.min(u.endLine,r.endLine)).join('\n').trim())))throw Error('本卡声明的来源片段没有对应摘录');
 return ranges;
}
export const quoteText=(source:string,range:QuoteRange)=>source.split('\n').slice(range.startLine-1,range.endLine).join('\n');
// Literal quotation: source syntax must not create links, embeds or code processors.
const quoteLine=(line:string)=>'> '+line.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/([\\`*_[\]{}()#+.!|>~])/g,'\\$1');
export function taskCardBody(source:string,card:Pick<TaskCard,'body'|'quotes'>):string {
 if(!card.quotes?.length)return card.body;
 return card.quotes.map(range=>'原文摘录（快照第 '+range.startLine+'～'+range.endLine+' 行）：\n\n'+quoteText(source,range).split('\n').map(quoteLine).join('\n')).join('\n\n')+(card.body.trim()?'\n\n摘录说明（AI整理，待核对）：\n\n'+card.body:'');
}
