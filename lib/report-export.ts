import JSZip from 'jszip';
/** Add an OOXML gray style while retaining the existing number format and original values. */
export async function styleInactiveReportCells(bytes:ArrayBuffer|Uint8Array,cells:[number,number][]):Promise<Uint8Array> {
    const zip=await JSZip.loadAsync(bytes),stylePath='xl/styles.xml',sheetPath='xl/worksheets/sheet1.xml';
    let styles=await zip.file(stylePath)?.async('string'),sheet=await zip.file(sheetPath)?.async('string');
    if(!styles||!sheet)throw Error('리포트의 Excel 스타일을 읽지 못했습니다.');
    function append(tag:string,content:string) {
        const pattern=new RegExp('<'+tag+' count="(\\d+)"[^>]*>([\\s\\S]*?)</'+tag+'>');
        const found=pattern.exec(styles!);if(!found)throw Error('Excel 스타일 형식이 올바르지 않습니다.');
        const id=Number(found[1]);styles=styles!.replace(found[0],'<'+tag+' count="'+(id+1)+'">'+found[2]+content+'</'+tag+'>');return id;
    }
    const fill=append('fills','<fill><patternFill patternType="solid"><fgColor rgb="FFE5E7EB"/><bgColor indexed="64"/></patternFill></fill>');
    const font=append('fonts','<font><sz val="11"/><color rgb="FF4B5563"/><name val="Calibri"/></font>');
    const original=/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles)?.[1].match(/<xf\b[^>]*(?:\/>|>[\s\S]*?<\/xf>)/g);
    if(!original)throw Error('Excel 셀 스타일이 없습니다.');
    const variants=new Map<number,number>();
    const column=(index:number)=>{let label='';for(let n=index+1;n;n=Math.floor((n-1)/26))label=String.fromCharCode(65+(n-1)%26)+label;return label;};
    for(const [row,col] of cells) {
        if(!Number.isInteger(row)||!Number.isInteger(col)||row<0||col<2)continue;
        const ref=column(col)+(row+1),pattern=new RegExp('<c\\b(?=[^>]*\\br="'+ref+'")([^>]*?)>');
        const match=pattern.exec(sheet);if(!match)continue;
        const base=Number(/\bs="(\d+)"/.exec(match[1])?.[1]??0);
        let variant=variants.get(base);
        if(variant===undefined) {
            let xf=original[base];if(!xf)throw Error('Excel 셀 스타일 참조가 올바르지 않습니다.');
            for(const [attribute,value] of [['fillId',fill],['fontId',font],['applyFill',1],['applyFont',1]] as const) {
                const regex=new RegExp('\\b'+attribute+'="[^"]*"');
                xf=regex.test(xf)?xf.replace(regex,attribute+'="'+value+'"'):xf.replace('<xf','<xf '+attribute+'="'+value+'"');
            }
            variant=append('cellXfs',xf);variants.set(base,variant);
        }
        const attributes=match[1].replace(/\s+s="\d+"/,'');sheet=sheet.replace(match[0],'<c'+attributes+' s="'+variant+'">');
    }
    zip.file(stylePath,styles);zip.file(sheetPath,sheet);return zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
}