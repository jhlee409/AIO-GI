import type {ArchiveCsv} from './archive-csv.ts';
export interface CsvWritable {write(data:string):Promise<void>;close():Promise<void>;abort():Promise<void>}
export interface CsvFileHandle {createWritable():Promise<CsvWritable>}
export interface CsvDirectoryHandle {name:string;getFileHandle(name:string,options?:{create?:boolean}):Promise<CsvFileHandle>}
export type CsvDirectoryPicker=(options:{id:string;mode:'readwrite'})=>Promise<CsvDirectoryHandle>;
export async function saveArchiveCsv(options:{chooseDirectory:CsvDirectoryPicker;load:()=>Promise<ArchiveCsv>;confirmOverwrite:(name:string)=>boolean}) {
    // The native picker must be the first awaited action to retain the button's user activation.
    const directory=await options.chooseDirectory({id:'aio-gi-backup-csv',mode:'readwrite'});
    const output=await options.load();let existing:CsvFileHandle|undefined;
    if(!output.fileName.endsWith('.csv')||/[<>:"\\/|?*\x00-\x1f]/.test(output.fileName))throw Error('CSV 파일 이름이 올바르지 않습니다.');
    try {existing=await directory.getFileHandle(output.fileName);}
    catch(error){if((error as {name?:string}).name!=='NotFoundError')throw error;}
    if(existing&&!options.confirmOverwrite(output.fileName))return {cancelled:true};
    const file=existing??await directory.getFileHandle(output.fileName,{create:true});
    const writable=await file.createWritable();
    try {await writable.write(output.csv);await writable.close();}
    catch(error){await writable.abort().catch(()=>{});throw error;}
    return {cancelled:false,fileName:output.fileName,directory:directory.name,records:output.records};
}