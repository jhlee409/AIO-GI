import assert from 'node:assert/strict';
import { once } from 'node:events';
import net from 'node:net';
import test from 'node:test';
import nodemailer from 'nodemailer';

test('Nodemailer delivers a UTF-8 message once and rejects an invalid recipient on local SMTP', async () => {
  const delivered = [];
  const connections = new Set();
  const server = net.createServer(socket => {
    connections.add(socket);
    socket.on('close', () => connections.delete(socket));
    socket.setEncoding('utf8');
    socket.write('220 localhost SMTP ready\r\n');
    let pending = '', recipient = '', message = null;
    socket.on('data', data => {
      pending += data;
      let end;
      while ((end = pending.indexOf('\r\n')) !== -1) {
        const line = pending.slice(0, end);
        pending = pending.slice(end + 2);
        if (message !== null) {
          if (line === '.') {
            delivered.push({ recipient, message: message.join('\r\n') });
            message = null;
            socket.write('250 queued\r\n');
          } else {
            message.push(line);
          }
        } else if (/^(EHLO|HELO) /i.test(line)) {
          socket.write('250 localhost\r\n');
        } else if (/^MAIL FROM:/i.test(line)) {
          socket.write('250 sender accepted\r\n');
        } else if (/^RCPT TO:/i.test(line)) {
          recipient = line;
          socket.write(line.includes('owner@example.test') ? '250 recipient accepted\r\n' : '550 recipient rejected\r\n');
        } else if (line === 'DATA') {
          message = [];
          socket.write('354 enter message\r\n');
        } else if (line === 'QUIT') {
          socket.end('221 goodbye\r\n');
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const transport = nodemailer.createTransport({
    host: '127.0.0.1', port: server.address().port, secure: false,
    ignoreTLS: true, connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 5000,
  });
  try {
    const message = { from: 'sender@example.test', subject: '한글 시험', text: '교육 결과', messageId: '<synthetic@example.test>' };
    const result = await transport.sendMail({ ...message, to: 'owner@example.test' });
    assert.deepEqual(result.accepted, ['owner@example.test']);
    assert.deepEqual(result.rejected, []);
    assert.equal(delivered.length, 1);
    assert.match(delivered[0].recipient, /owner@example\.test/);
    assert.match(delivered[0].message, /Message-ID: <synthetic@example\.test>/i);
    assert.match(delivered[0].message, /charset=utf-8/i);
    await assert.rejects(transport.sendMail({ ...message, to: 'invalid@example.test' }), error => error.responseCode === 550);
    assert.equal(delivered.length, 1);
  } finally {
    transport.close();
    for (const socket of connections) socket.destroy();
    await new Promise(resolve => server.close(resolve));
  }
});
