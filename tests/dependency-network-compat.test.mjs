import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import test from 'node:test';
const require=createRequire(import.meta.url);
const proxyaddr=require('proxy-addr');
const express=require('express');
const firebaseDatabaseRequire=createRequire(require.resolve('@firebase/database'));
const {Client: FirebaseWebSocketClient}=firebaseDatabaseRequire('faye-websocket');
const {WebSocketServer}=require('ws');

test('network: proxy trust preserves normal IPv4 rules and rejects mapped-prefix spoofing',()=>{
    const trusted=proxyaddr.compile(['loopback','10.0.0.0/8']);
    assert.equal(trusted('127.0.0.1'),true);
    assert.equal(trusted('10.2.3.4'),true);
    assert.equal(trusted('198.51.100.10'),false);
    const mapped=proxyaddr.compile('::ffff:10.0.0.0/8');
    assert.equal(mapped('198.51.100.10'),false);
});

test('network: Express keeps trusted-proxy and direct-client IP behavior',async()=>{
    const app=express();app.set('trust proxy','loopback');
    app.get('/ip',(request,response)=>response.json({ip:request.ip}));
    const server=http.createServer(app);server.listen(0,'127.0.0.1');await once(server,'listening');
    try{
        const url=`http://127.0.0.1:${server.address().port}/ip`;
        const headers={'X-Forwarded-For':'203.0.113.45'};
        assert.equal((await (await fetch(url,{headers,signal:AbortSignal.timeout(5000)})).json()).ip,'203.0.113.45');
        app.set('trust proxy',false);
        assert.equal((await (await fetch(url,{headers,signal:AbortSignal.timeout(5000)})).json()).ip,'127.0.0.1');
    }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test('network: Firebase WebSocket client handles UTF-8, binary and fragmented RFC6455 frames',async()=>{
    const server=new WebSocketServer({host:'127.0.0.1',port:0});await once(server,'listening');
    const binary=Buffer.from([0,1,127,128,255]);
    server.on('connection',socket=>socket.on('message',message=>{
        assert.equal(message.toString(),'한글 시험 메시지');
        socket.send(message.toString());
        socket.send('부분',{fin:false});socket.send('메시지',{fin:true});
        socket.send(binary);
    }));
    const client=new FirebaseWebSocketClient(`ws://127.0.0.1:${server.address().port}/synthetic`);
    let timer;
    try{
        const messages=await new Promise((resolve,reject)=>{
            const received=[];
            timer=setTimeout(()=>reject(Error('Local WebSocket exchange timed out')),7000);
            client.on('error',event=>reject(Error(event.message)));
            client.on('open',()=>client.send('한글 시험 메시지'));
            client.on('message',event=>{received.push(event.data);if(received.length===3)resolve(received)});
        });
        assert.equal(messages[0],'한글 시험 메시지');assert.equal(messages[1],'부분메시지');
        assert.deepEqual(Buffer.from(messages[2]),binary);
    }finally{
        clearTimeout(timer);client.close();for(const socket of server.clients)socket.terminate();
        await new Promise(resolve=>server.close(resolve));
    }
});
