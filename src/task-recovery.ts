import {diagnosticCode,DiagnosticCode,DiagnosticStage,DiagnosticPhase} from './diagnostics';
export interface TaskFailure {stage:DiagnosticStage;batch:string;code:DiagnosticCode;}
export interface TaskRecovery {failures:TaskFailure[];retainedUnitIds:number[];}
export {TaskPauseError,TaskPersistenceError} from './diagnostics';
export const temporaryCodes=new Set<DiagnosticCode>(['rate_limit','timeout','network','service']);
export const localCodes=new Set<DiagnosticCode>(['json','validation','identity','coverage','links','truncated','context','plan_field','plan_empty','plan_budget','filtered','incomplete']);
export function recoveryCode(error:unknown,phase:DiagnosticPhase='operation'):DiagnosticCode{return /拒绝回答|refusal|content_filter/i.test(String(error))?'filtered':diagnosticCode(error,phase);}
export function abortableDelay(ms:number,signal:AbortSignal):Promise<void>{return new Promise((resolve,reject)=>{if(signal.aborted){reject(Error('已停止'));return;}const abort=()=>{clearTimeout(timer);reject(Error('已停止'));};const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);signal.addEventListener('abort',abort,{once:true});});}
