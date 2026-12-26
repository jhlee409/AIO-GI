import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const DEFAULT_PROJECT='amcgi-bulletin';
const RESOURCE_FILTER='resource.type="cloud_run_revision" AND resource.labels.service_name="ssramcgibulletin" AND jsonPayload.aioOps="v1"';
const HEARTBEATS=[
    ['emt-reconcile','emt_heartbeat','EMT queue reconciliation',720],
    ['result-mail','mail_heartbeat','Simulator result mail reconciliation',720],
    ['education-mail','education_mail_heartbeat','Education mail review scan',720],
    ['analysis-server','python_heartbeat','Private analysis server probe',2700],
    ['cleanup','cleanup_heartbeat','Education retention cleanup',9000],
];
const COUNTERS=[
    ['execution_failure','Operations execution failure','(jsonPayload.event="health" AND jsonPayload.outcome="failure") OR jsonPayload.event="telemetry-failure"'],
    ['analysis_backlog','Delayed analysis queue','jsonPayload.event="attention" AND jsonPayload.component="emt-reconcile" AND jsonPayload.outcome="delayed"'],
    ['mail_attention','Mail delivery review required','jsonPayload.event="attention" AND (jsonPayload.component="result-mail" OR jsonPayload.component="education-mail")'],
];

export function buildMonitoringPlan(project=DEFAULT_PROJECT,notificationChannels=[]){
    if(!/^[a-z][a-z0-9-]{3,50}$/.test(project))throw new Error('Invalid Google Cloud project');
    for(const channel of notificationChannels){if(!channel.startsWith(`projects/${project}/notificationChannels/`)||!/^\d+$/.test(channel.split('/').at(-1)))throw new Error('Use a notification channel in the selected project');}
    const metrics=[],policies=[];
    function addMetric(key,label,condition){
        const name=`aio_ops_v1_${key}`;
        metrics.push({name,description:label,filter:`${RESOURCE_FILTER} AND (${condition})`,metricDescriptor:{metricKind:'DELTA',valueType:'INT64',unit:'1'}});
        return `resource.type="cloud_run_revision" AND resource.label.service_name="ssramcgibulletin" AND metric.type="logging.googleapis.com/user/${name}"`;
    }
    function addPolicy(key,label,condition,content){
        policies.push({displayName:`AIO-GI · ${label}`,userLabels:{aio_ops_key:key},combiner:'OR',enabled:true,conditions:[{displayName:label,...condition}],
            documentation:{mimeType:'text/markdown',content:`${content}\n\n관리자 패널의 운영장애 관리에서 현재 상태를 확인하세요. https://amcgi-bulletin.web.app/admin`},
            notificationChannels:[...notificationChannels]});
    }
    for(const [component,key,label,seconds] of HEARTBEATS){
        const filter=addMetric(key,label,`jsonPayload.event="health" AND jsonPayload.component="${component}"`);
        addPolicy(key,`${label} heartbeat missing`,{conditionAbsent:{filter,duration:`${seconds}s`,trigger:{count:1},
            aggregations:[{alignmentPeriod:'60s',perSeriesAligner:'ALIGN_SUM',crossSeriesReducer:'REDUCE_SUM'}]}},
        `No recorded heartbeat for ${seconds/60} minutes. Check Cloud Scheduler, Cloud Run and the last completed execution. This condition requires at least one heartbeat after activation.`);
    }
    for(const [key,label,condition] of COUNTERS){
        const filter=addMetric(key,label,condition);
        addPolicy(key,label,{conditionThreshold:{filter,comparison:'COMPARISON_GT',thresholdValue:0,duration:'0s',trigger:{count:1},
            aggregations:[{alignmentPeriod:'300s',perSeriesAligner:'ALIGN_SUM',crossSeriesReducer:'REDUCE_SUM'}]}},
        'An operational event requires review. Check the component and aggregate event in Cloud Logging; retry only through the administrator workflow.');
    }
    const schedulerMetric='aio_ops_v1_scheduler_errors';
    metrics.push({name:schedulerMetric,description:'Repeated Cloud Scheduler errors before or after the target is reached',
        filter:'resource.type="cloud_scheduler_job" AND resource.labels.location="asia-northeast3" AND (resource.labels.job_id="emt-job-reconcile" OR resource.labels.job_id="cleanup-emt-visualization") AND severity>=ERROR',
        metricDescriptor:{metricKind:'DELTA',valueType:'INT64',unit:'1'}});
    addPolicy('scheduler_errors','Repeated Scheduler execution errors',{conditionThreshold:{
        filter:`resource.type="cloud_scheduler_job" AND metric.type="logging.googleapis.com/user/${schedulerMetric}"`,comparison:'COMPARISON_GT',thresholdValue:1,duration:'0s',trigger:{count:1},
        aggregations:[{alignmentPeriod:'300s',perSeriesAligner:'ALIGN_SUM',crossSeriesReducer:'REDUCE_SUM'}]}},
        'Two or more Cloud Scheduler errors within five minutes. Check target authentication, response status and any planned education-cycle pause.');
    return {project,metrics,policies};
}

const canonical=value=>JSON.stringify(value,(_,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.entries(item).sort(([a],[b])=>a.localeCompare(b))):item);
const policyOwner=policy=>policy.userLabels?.aio_ops_key;
function comparableCondition(condition){
    const kind=condition.conditionAbsent?'conditionAbsent':'conditionThreshold';
    const value=condition[kind]??{};
    return {displayName:condition.displayName,[kind]:{filter:value.filter,duration:value.duration??'0s',trigger:{count:value.trigger?.count??1},
        aggregations:(value.aggregations??[]).map(a=>({alignmentPeriod:a.alignmentPeriod,perSeriesAligner:a.perSeriesAligner,crossSeriesReducer:a.crossSeriesReducer,groupByFields:a.groupByFields??[]})),
        ...(kind==='conditionThreshold'?{comparison:value.comparison,thresholdValue:value.thresholdValue??0}:{})}};
}

/** Create only missing resources; explicit channel arguments may update owned policies. */
export async function applyMonitoringPlan(plan,request,channelsExplicit=false){
    const logBase=`https://logging.googleapis.com/v2/projects/${plan.project}/metrics`;
    const policyBase=`https://monitoring.googleapis.com/v3/projects/${plan.project}/alertPolicies`;
    const changes=[];
    for(const metric of plan.metrics){
        const found=await request('GET',`${logBase}/${metric.name}`,undefined,true);
        if(!found){await request('POST',logBase,metric);changes.push({metric:metric.name,action:'created'});}
        else{
            if(found.filter!==metric.filter||found.disabled===true||found.metricDescriptor?.metricKind!=='DELTA'||found.metricDescriptor?.valueType!=='INT64')throw new Error(`Existing metric differs: ${metric.name}`);
            changes.push({metric:metric.name,action:'unchanged'});
        }
    }
    const existing=[];let pageToken='';
    do{
        const page=await request('GET',`${policyBase}?pageSize=100${pageToken?`&pageToken=${encodeURIComponent(pageToken)}`:''}`);
        existing.push(...(page.alertPolicies??[]));pageToken=page.nextPageToken??'';
    }while(pageToken);
    for(const policy of plan.policies){
        const matches=existing.filter(current=>policyOwner(current)===policyOwner(policy)||current.displayName===policy.displayName);
        if(matches.length>1||matches.some(current=>policyOwner(current)!==policyOwner(policy)))throw new Error(`Conflicting alert policy: ${policy.displayName}`);
        const current=matches[0];
        if(!current){await request('POST',policyBase,policy);changes.push({policy:policy.displayName,action:'created'});continue;}
        if(canonical(current.conditions.map(comparableCondition))!==canonical(policy.conditions.map(comparableCondition))||current.combiner!==policy.combiner)throw new Error(`Existing policy differs: ${policy.displayName}`);
        if(channelsExplicit&&canonical([...(current.notificationChannels??[])].sort())!==canonical([...policy.notificationChannels].sort())){
            await request('PATCH',`https://monitoring.googleapis.com/v3/${current.name}?updateMask=notificationChannels`,{notificationChannels:policy.notificationChannels});
            changes.push({policy:policy.displayName,action:'channels updated'});
        }else changes.push({policy:policy.displayName,action:current.enabled===false?'disabled (preserved)':'unchanged'});
    }
    return changes;
}

export async function main(args=process.argv.slice(2)){
    let project=DEFAULT_PROJECT,apply=false;const channels=[];
    for(let index=0;index<args.length;index++){
        const arg=args[index];
        if(arg==='--apply')apply=true;
        else if(arg==='--dry-run')apply=false;
        else if(arg==='--project')project=args[++index]??'';
        else if(arg==='--channel')channels.push(args[++index]??'');
        else throw new Error(`Unknown option: ${arg}`);
    }
    const plan=buildMonitoringPlan(project,channels);
    if(!apply){console.log(JSON.stringify({dryRun:true,...plan},null,2));return;}
    // A dry run never reads authentication or contacts a cloud endpoint. Apply is an explicit separate operation.
    const token=(process.platform==='win32'?execFileSync('cmd.exe',['/d','/c','gcloud.cmd auth print-access-token --quiet'],{encoding:'utf8',windowsHide:true}):
        execFileSync('gcloud',['auth','print-access-token','--quiet'],{encoding:'utf8'})).trim();
    if(!token)throw new Error('Google Cloud authentication unavailable');
    const request=async(method,url,body,allowMissing=false)=>{
        const response=await fetch(url,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30_000)});
        if(response.status===404&&allowMissing)return null;
        if(!response.ok)throw new Error(`Google Cloud request failed (HTTP ${response.status})`);
        return response.json();
    };
    const changes=await applyMonitoringPlan(plan,request,channels.length>0);
    console.log(JSON.stringify({project,changes},null,2));
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
    main().catch(error=>{console.error(error.message);process.exitCode=1;});
}
