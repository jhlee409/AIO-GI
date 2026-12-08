import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';
const require=createRequire(import.meta.url);
const storageRequire=createRequire(require.resolve('@google-cloud/storage'));
const {XMLParser}=storageRequire('fast-xml-parser');
const {TransferManager}=require('@google-cloud/storage');

test('XML: actual GCS multipart upload parses initiation and builds ordered completion XML with mocked transport',async()=>{
    const folder=fs.mkdtempSync(path.join(os.tmpdir(),'aio-security-xml-'));
    const file=path.join(folder,'synthetic.bin');
    fs.writeFileSync(file,Buffer.alloc(6*1024*1024,0x42));
    const parts=[];let completed=false;
    const bucket={name:'synthetic-only',storage:{apiEndpoint:'https://storage.googleapis.com',
        retryOptions:{maxRetries:0,retryDelayMultiplier:1,maxRetryDelay:1,totalTimeout:2,autoRetry:false,retryableErrorFn:()=>false},
        authClient:{request:async options=>{
            const url=new URL(options.url);
            assert.equal(url.hostname,'synthetic-only.storage.googleapis.com');
            if(url.searchParams.has('uploads'))return {data:'<InitiateMultipartUploadResult><Bucket>synthetic-only</Bucket><UploadId>synthetic-upload</UploadId></InitiateMultipartUploadResult>'};
            assert.equal(url.searchParams.get('uploadId'),'synthetic-upload');
            if(options.method==='PUT'){
                const number=Number(url.searchParams.get('partNumber'));assert.ok(number===1||number===2);
                assert.ok(Buffer.isBuffer(options.body));
                assert.equal(options.headers['Content-MD5'],createHash('md5').update(options.body).digest('base64'));
                parts.push({number,bytes:options.body.length});
                return {data:'',headers:{etag:`"etag-${number}"`}};
            }
            assert.equal(options.method,'POST');
            const xml=new XMLParser().parse(options.body).CompleteMultipartUpload;
            assert.deepEqual(xml.Part,[{PartNumber:1,ETag:'"etag-1"'},{PartNumber:2,ETag:'"etag-2"'}]);
            completed=true;return {data:'<CompleteMultipartUploadResult><ETag>complete</ETag></CompleteMultipartUploadResult>'};
        }}
    }};
    try{
        await new TransferManager(bucket).uploadFileInChunks(file,{chunkSizeBytes:5*1024*1024,validation:'md5',concurrencyLimit:2});
        assert.equal(completed,true);assert.equal(parts.length,2);
        assert.equal(parts.reduce((sum,part)=>sum+part.bytes,0),6*1024*1024);
    }finally{
        assert.equal(path.dirname(folder),path.resolve(os.tmpdir()));
        assert.equal(fs.lstatSync(folder).isSymbolicLink(),false);
        fs.rmSync(folder,{recursive:true,force:true});
    }
});

test('XML: AWS tooling parser and builder retain escaped Unicode and element text',()=>{
    const xml=require('@aws-sdk/xml-builder');
    const value='한글 & <문자> "인용"';
    const node=xml.XmlNode.of('Value',value);
    const built='<Result>'+node.toString()+'</Result>';
    assert.equal(xml.parseXML(built).Result.Value,value);
    assert.equal(xml.parseXML('<Result><Empty/></Result>').Result.Empty,'');
});
