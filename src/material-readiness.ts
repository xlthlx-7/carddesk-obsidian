import {MaterialRecord,materialPagePending} from './material-types';
/** Examined pages, readable text and unresolved failures are distinct facts. */
export function materialReadiness(r:MaterialRecord){
 const total=r.to-r.from+1,checked=r.pages.length,text=r.pages.filter(p=>p.method!=='empty'&&!!p.text.trim()).length,pending=r.pages.filter(materialPagePending).length;
 return {total,checked,text,pending,missing:Math.max(0,total-checked),complete:checked===total&&pending===0};
}
