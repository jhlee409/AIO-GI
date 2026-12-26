import { NextRequest,NextResponse } from 'next/server';
import { requireAdmin,requireUser,withTrainingCycleWrite } from '@/lib/api-auth';
import { getAdminDb,getAdminStorage } from '@/lib/firebase-admin';
import { claimPrivateUpload,finishPrivateUpload,UploadAccessError } from '@/lib/private-upload';
import { isContentObjectPath,validContentMedia } from '@/lib/private-upload-policy';

const headers={'Cache-Control':'private, no-store'};
const categories=['anatomy','surgery','radiology','pathology','general'];
const timestamp=(value:unknown)=>{
    if(value&&typeof value==='object'&&'toDate' in value&&typeof value.toDate==='function')return value.toDate().toISOString();
    if(value instanceof Date)return value.toISOString();
    return typeof value==='string'?value:new Date(0).toISOString();
};
const publicEntry=(id:string,data:FirebaseFirestore.DocumentData)=>({
    id,title:String(data.title||''),description:String(data.description||''),type:data.type,category:data.category,storagePath:data.storagePath,
    fileSize:data.fileSize,duration:data.duration,createdAt:timestamp(data.createdAt),updatedAt:timestamp(data.updatedAt),createdBy:data.createdBy,
});
export async function GET(request:NextRequest){
    const access=await requireUser(request);if(access instanceof NextResponse)return access;
    try{
        const id=request.nextUrl.searchParams.get('id'),category=request.nextUrl.searchParams.get('category');
        const collection=getAdminDb().collection('contents');
        if(id){
            if(!/^[A-Za-z0-9_-]{1,150}$/.test(id))return NextResponse.json({error:'자료 ID를 확인해주세요.'},{status:400,headers});
            const doc=await collection.doc(id).get(),data=doc.data();
            if(!data||!validContentMedia(data.type)||typeof data.storagePath!=='string'||!isContentObjectPath(data.storagePath,data.type))
                return NextResponse.json({error:'자료를 찾을 수 없습니다.'},{status:404,headers});
            const file=getAdminStorage().bucket().file(data.storagePath);
            const [url]=await file.getSignedUrl({version:'v4',action:'read',expires:Date.now()+60*60000});
            return NextResponse.json({...publicEntry(id,data),downloadUrl:url},{headers});
        }
        const snapshot=await collection.orderBy('createdAt','desc').get();
        return NextResponse.json({contents:snapshot.docs.filter(doc=>!category||doc.data().category===category)
            .map(doc=>publicEntry(doc.id,doc.data()))},{headers});
    }catch{return NextResponse.json({error:'자료를 조회하지 못했습니다.'},{status:503,headers});}
}
export async function POST(request:NextRequest){
    const access=await requireAdmin(request);if(access instanceof NextResponse)return access;
    return withTrainingCycleWrite(async()=>{
        try{
            const {uploadId,title,description,type,category}=await request.json();
            if(typeof title!=='string'||!title.trim()||title.length>300||typeof description!=='string'||description.length>10000||
                !validContentMedia(type)||!categories.includes(category))return NextResponse.json({error:'자료 정보를 확인해주세요.'},{status:400,headers});
            const db=getAdminDb(),bucket=getAdminStorage().bucket();
            const record=await claimPrivateUpload(db,bucket,uploadId,access,'content','publish:'+uploadId);
            if(record.media!==type)return NextResponse.json({error:'자료 형식이 일치하지 않습니다.'},{status:403,headers});
            const doc=db.collection('contents').doc(record.id);
            try{await doc.create({title:title.trim(),description,type,category,storagePath:record.path,fileSize:record.size,createdBy:access.uid,createdAt:new Date(),updatedAt:new Date()});}
            catch(error){
                if(Number((error as {code?:number}).code)!==6&&(error as {code?:string}).code!=='already-exists')throw error;
                const existing=(await doc.get()).data();
                if(existing?.storagePath!==record.path||existing.createdBy!==access.uid)throw error;
            }
            await finishPrivateUpload(db,record,true);
            return NextResponse.json({success:true,id:record.id},{headers});
        }catch(error){
            return NextResponse.json({error:error instanceof UploadAccessError?error.message:'자료 등록에 실패했습니다.'},{status:error instanceof UploadAccessError?error.status:500,headers});
        }
    });
}
