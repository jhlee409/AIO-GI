import type { Firestore } from 'firebase-admin/firestore';

export const OPERATIONS_HEALTH_COLLECTION = 'admin_jobs/operations_health/components';
export const ANALYSIS_PROBE_INTERVAL_MS = 15 * 60_000;
export const OPERATIONS_COMPONENTS = [
    {id:'emt-reconcile',label:'분석 대기열',staleAfterMs:12*60_000},
    {id:'result-mail',label:'수행 결과 메일 처리',staleAfterMs:12*60_000},
    {id:'education-mail',label:'메일 장애 점검',staleAfterMs:12*60_000},
    {id:'analysis-server',label:'분석 서버 연결',staleAfterMs:45*60_000},
    {id:'cleanup',label:'자동 정리',staleAfterMs:150*60_000},
] as const;
export type OperationsComponent = typeof OPERATIONS_COMPONENTS[number]['id'];
export type HealthOutcome = 'success'|'failure'|'paused';
export interface HealthSample { outcome:HealthOutcome; counts?: Record<string,number> }
export interface OperationsHealth {
    id:OperationsComponent; label:string; staleAfterMs:number;
    state:HealthOutcome|'stale'|'unobserved'; lastFinishedAt:number; lastStartedAt:number;
    lastSuccessAt:number; lastFailureAt:number; durationMs:number; counts:Record<string,number>;
}

const refFor = (db:Firestore,component:OperationsComponent) => db.collection(OPERATIONS_HEALTH_COLLECTION).doc(component);
const countValues = (value:Record<string,number>|undefined) => Object.fromEntries(Object.entries(value??{}).filter(([,count])=>Number.isFinite(count)&&count>=0));
export async function boundedTelemetry<T>(work:Promise<T>):Promise<T> {
    let timeout:ReturnType<typeof setTimeout>|undefined;
    try{return await Promise.race([work,new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(new Error('Operational telemetry timeout')),5000);})]);}
    finally{if(timeout)clearTimeout(timeout);}
}

/** Structured operational events contain only component, reason codes and aggregate counts. */
export function emitOperationsEvent(component:OperationsComponent|'education-mail',event:'health'|'attention'|'telemetry-failure',outcome:HealthOutcome|'failed'|'uncertain'|'delayed',counts?:Record<string,number>) {
    const severity=outcome==='success'||outcome==='paused'?'INFO':outcome==='failure'?'ERROR':'WARNING';
    console.log(JSON.stringify({severity,aioOps:'v1',component,event,outcome,...countValues(counts)}));
}

/** Health telemetry lives outside training records. A telemetry write must never fail learning work. */
export async function recordOperationsHealth(db:Firestore|(()=>Firestore),component:OperationsComponent,sample:HealthSample,startedAt:number,finishedAt=Date.now()) {
    const counts=countValues(sample.counts);
    emitOperationsEvent(component,'health',sample.outcome,counts);
    if((counts.delayed??0)>0)emitOperationsEvent(component,'attention','delayed',{delayed:counts.delayed});
    if((counts.reviewRequired??0)>0)emitOperationsEvent(component,'attention','uncertain',{reviewRequired:counts.reviewRequired});
    try{
        const store=typeof db==='function'?db():db;
        const ref=refFor(store,component);
        await boundedTelemetry(store.runTransaction(async tx=>{
            const old=(await tx.get(ref)).data()??{};
            const isLatest=startedAt>=Number(old.lastStartedAt??0);
            const lastSuccessAt=sample.outcome==='success'?Math.max(Number(old.lastSuccessAt??0),finishedAt):Number(old.lastSuccessAt??0);
            const lastFailureAt=sample.outcome==='failure'?Math.max(Number(old.lastFailureAt??0),finishedAt):Number(old.lastFailureAt??0);
            tx.set(ref,{...old,lastSuccessAt,lastFailureAt,...(isLatest?{state:sample.outcome,lastStartedAt:startedAt,lastFinishedAt:finishedAt,durationMs:Math.max(0,finishedAt-startedAt),counts}:{})});
        }));
    }catch{emitOperationsEvent(component,'telemetry-failure','failure');}
}

export async function monitorOperationsWork<T extends HealthSample|void>(db:Firestore,component:OperationsComponent,work:()=>Promise<T>,clock=Date.now):Promise<T> {
    const started=clock();
    try{
        const result=await work();
        await recordOperationsHealth(db,component,result??{outcome:'success'},started,clock());
        return result;
    }catch(error){
        await recordOperationsHealth(db,component,{outcome:'failure'},started,clock());
        throw error;
    }
}

/** Prevent concurrent scheduled invocations from repeatedly warming the private analysis service. */
export async function claimAnalysisProbe(db:Firestore,now=Date.now()) {
    const ref=refFor(db,'analysis-server');
    return boundedTelemetry(db.runTransaction(async tx=>{
        const old=(await tx.get(ref)).data()??{};
        if(Number(old.nextProbeAt??0)>now)return false;
        tx.set(ref,{...old,nextProbeAt:now+ANALYSIS_PROBE_INTERVAL_MS});
        return true;
    }));
}

export async function monitorAnalysisProbe(db:Firestore,probe:()=>Promise<void>,clock=Date.now) {
    const started=clock();
    try{
        if(!await claimAnalysisProbe(db,started))return;
        await probe();
        await recordOperationsHealth(db,'analysis-server',{outcome:'success'},started,clock());
    }catch{await recordOperationsHealth(db,'analysis-server',{outcome:'failure'},started,clock());}
}

export async function readOperationsHealth(db:Firestore,now=Date.now()):Promise<OperationsHealth[]> {
    return Promise.all(OPERATIONS_COMPONENTS.map(async component=>{
        const saved=(await refFor(db,component.id).get()).data()??{};
        const lastFinishedAt=Number(saved.lastFinishedAt??0);
        const status:HealthOutcome|undefined=['success','failure','paused'].includes(saved.state)?saved.state:undefined;
        const state:OperationsHealth['state']=!lastFinishedAt||!status?'unobserved':now-lastFinishedAt>component.staleAfterMs?'stale':status;
        return {...component,state,lastFinishedAt,lastStartedAt:Number(saved.lastStartedAt??0),lastSuccessAt:Number(saved.lastSuccessAt??0),lastFailureAt:Number(saved.lastFailureAt??0),durationMs:Number(saved.durationMs??0),counts:countValues(saved.counts)};
    }));
}
