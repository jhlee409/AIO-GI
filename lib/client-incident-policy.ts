/** Only allowlisted technical values may leave the browser; never raw messages, files or URLs. */
export const CLIENT_INCIDENT_KINDS = ['browser','upload'] as const;
export type ClientIncidentKind = typeof CLIENT_INCIDENT_KINDS[number];
export const CLIENT_INCIDENT_SOURCES = ['runtime','promise','react','resource','upload'] as const;
export const CLIENT_INCIDENT_CODES = ['network','timeout','http','type','syntax','reference','resource','unexpected'] as const;
export const CLIENT_UPLOAD_MODULES = ['EMT','EMT-L','MT','SHT','LHT','content','schedule','unknown'] as const;
export const CLIENT_UPLOAD_STAGES = ['page','prepare','image-check','transfer','submit'] as const;
export type UploadStage = typeof CLIENT_UPLOAD_STAGES[number];
export type UploadModule = typeof CLIENT_UPLOAD_MODULES[number];
export interface ClientIncidentReport {
    id:string;kind:ClientIncidentKind;source:typeof CLIENT_INCIDENT_SOURCES[number];
    code:typeof CLIENT_INCIDENT_CODES[number];route:string;module:UploadModule;stage:UploadStage;
    status?:number;asset?:string;line?:number;column?:number;count:number;
}
export const CLIENT_ROUTES = ['/','/login','/admin','/admin/contents/upload','/instructor','/submitted-video','/courses/[category]','/other'] as const;
export function clientIncidentRoute(pathname:string):string {
    if(pathname.startsWith('/courses/'))return '/courses/[category]';
    if(pathname==='/admin/contents/upload')return pathname;
    if(pathname==='/admin'||pathname.startsWith('/admin/'))return '/admin';
    return (CLIENT_ROUTES as readonly string[]).includes(pathname)?pathname:'/other';
}
export function clientIncidentAsset(value:string,origin:string):string|undefined {
    try {const url=new URL(value,origin);if(url.origin===origin&&/^\/_next\/static\/(chunks|css)\/[a-zA-Z0-9_./-]{1,180}\.(js|css)$/.test(url.pathname)&&!url.pathname.includes('..'))return url.pathname;}
    catch { /* Malformed or external resources carry no diagnostic path. */ }
    return undefined;
}
export function clientFailureCode(error:unknown,status?:number):ClientIncidentReport['code'] {
    if(status&&status>=400)return 'http';
    try {
        const value=error as {name?:unknown;message?:unknown};
        const name=typeof value?.name==='string'?value.name:'';
        const message=typeof value?.message==='string'?value.message.slice(0,1000):typeof error==='string'?error.slice(0,1000):'';
        if(name==='TimeoutError'||/timeout|timed out|시간.*초과/i.test(message))return 'timeout';
        if(/network|failed to fetch|load failed|전송.*중단/i.test(message))return 'network';
        if(name==='TypeError')return 'type';if(name==='SyntaxError')return 'syntax';if(name==='ReferenceError')return 'reference';
    } catch { /* Even throwing error properties cannot break normal work. */ }
    return 'unexpected';
}
export function isClientIncidentCancellation(error:unknown):boolean {
    try{return (error as {name?:string})?.name==='AbortError';}catch{return false;}
}
/** Revalidate serialized browser storage and every server request, dropping arbitrary keys entirely. */
export function normalizeClientIncident(value:unknown):ClientIncidentReport|null {
    if(!value||typeof value!=='object')return null;
    const r=value as Record<string,unknown>;
    if(typeof r.id!=='string'||!/^[a-zA-Z0-9_-]{16,80}$/.test(r.id)||
        !CLIENT_INCIDENT_KINDS.includes(r.kind as ClientIncidentKind)||!CLIENT_INCIDENT_SOURCES.includes(r.source as ClientIncidentReport['source'])||
        !CLIENT_INCIDENT_CODES.includes(r.code as ClientIncidentReport['code'])||!CLIENT_ROUTES.includes(r.route as typeof CLIENT_ROUTES[number])||
        !CLIENT_UPLOAD_MODULES.includes(r.module as UploadModule)||!CLIENT_UPLOAD_STAGES.includes(r.stage as UploadStage)||
        !Number.isInteger(r.count)||Number(r.count)<1||Number(r.count)>100)return null;
    if(r.kind==='upload'?(r.source!=='upload'||r.stage==='page'):(r.source==='upload'||r.stage!=='page'||r.module!=='unknown'))return null;
    const report:ClientIncidentReport={id:r.id,kind:r.kind as ClientIncidentKind,source:r.source as ClientIncidentReport['source'],code:r.code as ClientIncidentReport['code'],route:r.route as string,module:r.module as UploadModule,stage:r.stage as UploadStage,count:Number(r.count)};
    if(r.status!==undefined){if(!Number.isInteger(r.status)||Number(r.status)<400||Number(r.status)>599)return null;report.status=Number(r.status);}
    if(r.asset!==undefined){if(typeof r.asset!=='string'||clientIncidentAsset(r.asset,'https://diagnostic.invalid')!==r.asset)return null;report.asset=r.asset;}
    for(const name of ['line','column'] as const)if(r[name]!==undefined){if(!Number.isInteger(r[name])||Number(r[name])<0||Number(r[name])>10000000)return null;report[name]=Number(r[name]);}
    return report;
}
export const clientIncidentCodeLabels:Record<ClientIncidentReport['code'],string>={network:'통신 실패',timeout:'응답 시간 초과',http:'서버 응답 오류',type:'브라우저 TypeError',syntax:'브라우저 SyntaxError',reference:'브라우저 ReferenceError',resource:'화면 구성 파일 로드 실패',unexpected:'예상하지 못한 오류'};
export const clientIncidentStageLabels:Record<UploadStage,string>={page:'화면 사용',prepare:'업로드 주소 준비', 'image-check':'이미지 검사 요청',transfer:'파일 전송',submit:'서버 제출 등록'};
