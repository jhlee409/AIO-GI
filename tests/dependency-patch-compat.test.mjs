import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {EventEmitter} from 'node:events';
import test from 'node:test';
const require=createRequire(import.meta.url);

test('patched dependencies: Firebase and Google SDK UUID consumers retain CommonJS ID round trips',()=>{
    for(const name of ['firebase-admin','@google-cloud/storage','gaxios','google-gax','teeny-request']){
        const consumer=createRequire(require.resolve(name));
        const uuid=consumer('uuid');
        const id=uuid.v4();
        assert.equal(uuid.validate(id),true,name);
        assert.equal(uuid.version(id),4,name);
        const bytes=uuid.parse(id);
        assert.equal(bytes.length,16,name);
        assert.equal(uuid.stringify(bytes),id,name);
    }
});

test('patched dependencies: application ESM UUID IDs preserve buffers and string format',async()=>{
    const uuid=await import('uuid');
    const buffer=new Uint8Array(18);
    uuid.v4({},buffer,1);
    const id=uuid.stringify(buffer.subarray(1,17));
    assert.equal(uuid.validate(id),true);
    assert.equal(uuid.version(id),4);
    assert.equal(buffer[0],0);assert.equal(buffer[17],0);
});

test('patched dependencies: ESLint and Firebase CLI retain schema validation in their own Ajv major',()=>{
    const cli=createRequire(require.resolve('firebase-tools/package.json'));
    const consumers=[createRequire(require.resolve('eslint')),createRequire(cli.resolve('exegesis'))];
    const schema={type:'object',required:['title','count'],additionalProperties:false,
        properties:{title:{type:'string',minLength:1},count:{type:'integer',minimum:0}}};
    for(const consumer of consumers){
        const module=consumer('ajv');const Ajv=module.default??module;
        const validate=new Ajv({allErrors:true}).compile(schema);
        assert.equal(validate({title:'한글 자료',count:3}),true);
        assert.equal(validate({title:'',count:-1,extra:true}),false);
        assert.ok(validate.errors.length>=2);
    }
});

test('patched dependencies: Express query parser keeps Unicode, nested values and arrays',()=>{
    const consumer=createRequire(require.resolve('express'));
    const qs=consumer('qs');
    const input={title:'한글 & 제목',filters:{month:'04',role:['F1','F2']},empty:''};
    const query=qs.stringify(input,{encodeValuesOnly:true,arrayFormat:'indices'});
    assert.deepEqual(qs.parse(query),input);
    assert.deepEqual(qs.parse('ids[]=one&ids[]=two&flag=true'),{ids:['one','two'],flag:'true'});
});

test('patched dependencies: Tailwind selector parser preserves attributes and nested selectors',()=>{
    const parser=require('postcss-selector-parser');
    const source='.card:is(.active, .ready) > [data-title="한글"]';
    const output=parser(root=>root.walkClasses(node=>{node.value='prefix-'+node.value;})).processSync(source);
    assert.equal(output,'.prefix-card:is(.prefix-active, .prefix-ready) > [data-title="한글"]');
});

test('patched dependencies: once resolves event arguments and cleans up on success and error',async()=>{
    const module=require('@tootallnate/once');const once=module.default??module;
    const emitter=new EventEmitter();const pending=once(emitter,'ready');
    emitter.emit('ready','한글 응답',42);
    assert.deepEqual(await pending,['한글 응답',42]);
    assert.equal(emitter.listenerCount('ready'),0);assert.equal(emitter.listenerCount('error'),0);
    const failed=once(emitter,'ready');const failure=new Error('synthetic transport failure');
    emitter.emit('error',failure);
    await assert.rejects(failed,error=>error===failure);
    assert.equal(emitter.listenerCount('ready'),0);assert.equal(emitter.listenerCount('error'),0);
});
