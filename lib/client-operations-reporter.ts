import {clientFailureCode,clientIncidentRoute,isClientIncidentCancellation,normalizeClientIncident,type ClientIncidentReport,type UploadStage,type UploadModule} from './client-incident-policy.ts';
export const CLIENT_INCIDENT_QUEUE_KEY='aio.operations.pending.v1';
const MAX_AGE=24*3600000,MAX_PENDING=20;
interface Pending {owner:string;at:number;report:ClientIncidentReport}
export interface ClientFailureContext {kind?:'browser'|'upload';source?:ClientIncidentReport['source'];module?:UploadModule;stage?:UploadStage;status?:number;asset?:string;line?:number;column?:number}
interface ReporterOptions {
    owner:string;storage?:Pick<Storage,'getItem'|'setItem'>;readOnly?:boolean|(()=>boolean);
    now?:()=>number;id?:()=>string;route:()=>string;online:()=>boolean;send:(report:ClientIncidentReport)=>Promise<number>;
}
export function createClientOperationsReporter(options:ReporterOptions) {
    const disabled=()=>typeof options.readOnly==='function'?options.readOnly():Boolean(options.readOnly);
    const now=options.now??Date.now,id=options.id??(()=>crypto.randomUUID());
    let pending:Pending[]=[],disposed=false,sending=false,retryAfter=0,timer:ReturnType<typeof setTimeout>|undefined;
    const recent=new Map<string,number>();
    const valid=(items:unknown):Pending[]=>Array.isArray(items)?items.flatMap((item:Pending)=>{
        const report=normalizeClientIncident(item?.report);
        return report&&typeof item.owner==='string'&&item.owner.length<=128&&Number.isFinite(item.at)&&item.at<=now()&&item.at>=now()-MAX_AGE?[{owner:item.owner,at:item.at,report}]:[];
    }).slice(-MAX_PENDING):[];
    if(!disabled())try{const saved=options.storage?.getItem(CLIENT_INCIDENT_QUEUE_KEY);pending=valid(JSON.parse(saved??'[]'));if(saved&&saved!==JSON.stringify(pending))options.storage?.setItem(CLIENT_INCIDENT_QUEUE_KEY,JSON.stringify(pending));}catch{ /* Private/blocked storage uses memory only. */ }
    const persist=()=>{try{options.storage?.setItem(CLIENT_INCIDENT_QUEUE_KEY,JSON.stringify(pending));}catch{ /* Never interfere with learning. */ }};
    const schedule=()=>{if(!timer&&!disposed&&!disabled())timer=setTimeout(()=>{timer=undefined;void flush();},1000);};
    async function flush() {
        if(disposed||disabled()||sending||!options.online()||!pending.length||now()<retryAfter)return;
        sending=true;
        try {
            const initialCount=pending.length;
            pending=valid(pending);
            let changed=pending.length!==initialCount;
            for(const item of pending.filter(p=>p.owner===options.owner).slice(0,5)) {
                if(disposed||disabled()||!options.online())break;
                let timeout:ReturnType<typeof setTimeout>|undefined;
                let status:number;
                try{status=await Promise.race([options.send(item.report),new Promise<number>(resolve=>{timeout=setTimeout(()=>resolve(0),4000);})]);}
                catch{status=0;}finally{clearTimeout(timeout);}
                if(status===202||[400,403,413,415].includes(status)) {
                    pending=pending.filter(p=>p.report.id!==item.report.id||p.owner!==item.owner);
                    changed=true;
                } else {
                    if(status===429)retryAfter=now()+60000;
                    break; // Retry on reconnection/timer; never report a reporting failure.
                }
            }
            if(changed&&!disposed&&!disabled())persist();
        }finally{sending=false;}
    }
    function report(error:unknown,context:ClientFailureContext={}) {
        if(disposed||disabled()||isClientIncidentCancellation(error))return;
        try {
            const kind=context.kind??'browser';
            const normalized=normalizeClientIncident({id:id(),kind,source:kind==='upload'?'upload':context.source??'runtime',code:context.source==='resource'?'resource':clientFailureCode(error,context.status),route:clientIncidentRoute(options.route()),module:context.module??'unknown',stage:context.stage??'page',count:1,
                ...(context.status&&context.status>=400?{status:context.status}:{}),...(context.asset?{asset:context.asset}:{}),...(context.line!==undefined?{line:context.line}:{}),...(context.column!==undefined?{column:context.column}:{})});
            if(!normalized)return;
            const fingerprint=JSON.stringify({...normalized,id:'',count:1}),time=now();
            for(const [key,at] of recent)if(time-at>=60000)recent.delete(key);
            const existing=pending.find(p=>p.owner===options.owner&&JSON.stringify({...p.report,id:'',count:1})===fingerprint&&time-p.at<60000);
            if(existing){existing.report.count=Math.min(100,existing.report.count+1);persist();return;}
            if(recent.has(fingerprint))return;
            recent.set(fingerprint,time);if(recent.size>100)recent.delete(recent.keys().next().value!);
            pending=valid(pending);pending.push({owner:options.owner,at:time,report:normalized});pending=pending.slice(-MAX_PENDING);
            persist();schedule();
        }catch{ /* Accessing an error or browser storage must never break the original operation. */ }
    }
    return {report,flush,dispose(){disposed=true;clearTimeout(timer);},pendingCount:()=>pending.filter(item=>item.owner===options.owner).length};
}
let active:ReturnType<typeof createClientOperationsReporter>|undefined;
export function setClientOperationsReporter(reporter:typeof active){active=reporter;}
/** Fire-and-forget and exception-safe; callers retain their original error handling and retry rules. */
export function reportClientFailure(error:unknown,context:ClientFailureContext={}) {try{active?.report(error,context);}catch{}}
