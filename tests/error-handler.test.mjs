import assert from 'node:assert/strict';
import test from 'node:test';
import { extractErrorMessage, getErrorDetails } from '../lib/error-handler.ts';

test('error details preserve standard Error and Firebase error fields', () => {
    const error = Object.assign(new Error('Missing account'), { code: 'auth/user-not-found', status: 403 });
    const details = getErrorDetails(error);
    assert.equal(details.message, 'Missing account');
    assert.equal(details.name, error.name);
    assert.equal(details.stack, error.stack);
    assert.equal(details.code, 'auth/user-not-found');
    assert.equal(details.status, 403);
    assert.equal(extractErrorMessage(error, 'fallback'), 'Missing account');
});

test('Storage error numbers and SMTP diagnostics remain available', () => {
    const error = {
        message: 'Delivery failed', code: 404, responseCode: 550,
        response: 'mailbox unavailable', command: 'RCPT TO', cause: { retry: false },
    };
    const details = getErrorDetails(error);
    assert.equal(details.code, 404);
    assert.equal(details.responseCode, 550);
    assert.equal(details.response, 'mailbox unavailable');
    assert.equal(details.command, 'RCPT TO');
    assert.equal(details.cause, error.cause);
});

test('unknown thrown values preserve readable legacy messages and safe fallback behavior', () => {
    assert.equal(getErrorDetails(null).message, undefined);
    assert.equal(getErrorDetails(undefined).code, undefined);
    assert.equal(getErrorDetails({ message: 123, stack: [] }).message, undefined);
    assert.equal(extractErrorMessage('legacy error', 'fallback'), 'legacy error');
    assert.equal(extractErrorMessage({ error: 'old API error' }, 'fallback'), 'old API error');
    assert.equal(extractErrorMessage({ detail: 'legacy' }, 'fallback'), '{"detail":"legacy"}');
    assert.equal(extractErrorMessage(undefined, 'fallback'), 'fallback');
    assert.equal(extractErrorMessage(new Error(''), 'fallback'), '');
});
