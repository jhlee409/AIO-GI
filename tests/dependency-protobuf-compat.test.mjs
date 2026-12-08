import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
const require=createRequire(import.meta.url);
const descriptorPath=path.resolve(path.dirname(require.resolve('@google-cloud/firestore')),'../protos/v1.json');
const descriptor=JSON.parse(fs.readFileSync(descriptorPath,'utf8'));
const document={
    name:'projects/demo-security/databases/(default)/documents/tests/synthetic',
    fields:{title:{stringValue:'한글 시험 자료'},count:{integerValue:'9007199254740993'},
        passed:{booleanValue:true},score:{doubleValue:0.75},blob:{bytesValue:Buffer.from([0,128,255])}},
    createTime:{seconds:'1796688000',nanos:123456789},
};

test('protobuf: installed Firestore schema preserves maps, UTF-8, 64-bit values, bytes and timestamps',()=>{
    const scoped=createRequire(require.resolve('@google-cloud/firestore'));
    const protobuf=scoped('protobufjs');
    const type=protobuf.Root.fromJSON(descriptor).lookupType('google.firestore.v1.Document');
    const decoded=type.toObject(type.decode(type.encode(type.fromObject(document)).finish()),{longs:String,bytes:Buffer});
    assert.equal(decoded.name,document.name);
    assert.equal(decoded.fields.title.stringValue,document.fields.title.stringValue);
    assert.equal(decoded.fields.count.integerValue,'9007199254740993');
    assert.equal(decoded.fields.passed.booleanValue,true);
    assert.equal(decoded.fields.score.doubleValue,0.75);
    assert.deepEqual(decoded.fields.blob.bytesValue,document.fields.blob.bytesValue);
    assert.deepEqual(decoded.createTime,document.createTime);
});

test('protobuf: Admin and client SDK gRPC serializers accept unchanged Firestore request and response shapes',()=>{
    const request={name:document.name,mask:{fieldPaths:['title','count']}};
    for(const owner of ['@google-cloud/firestore','@firebase/firestore']){
        const scoped=createRequire(require.resolve(owner));
        const loader=scoped('@grpc/proto-loader');
        const service=loader.fromJSON(descriptor,{longs:String,bytes:Buffer})['google.firestore.v1.Firestore'];
        const method=service.GetDocument;
        assert.deepEqual(method.requestDeserialize(method.requestSerialize(request)),request,owner);
        const response=method.responseDeserialize(method.responseSerialize(document));
        assert.equal(response.fields.count.integerValue,'9007199254740993',owner);
        assert.equal(response.fields.title.stringValue,'한글 시험 자료',owner);
        assert.deepEqual(response.fields.blob.bytesValue,document.fields.blob.bytesValue,owner);
        assert.deepEqual(response.createTime,document.createTime,owner);
    }
});
