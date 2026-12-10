import assert from 'node:assert/strict';
import test from 'node:test';
import { createSuperPdpSandboxReader } from '../../services/billing/providers/superpdp-sandbox.mjs';

const company = { id: 6, env: 'sandbox' };
const invoice = { id: 81, company_id: 6, direction: 'out' };
const event = { invoice_id: 81, id: 37, status_code: 'api:uploaded', created_at: '2026-12-10T10:00:00Z' };

function fixture(responses) {
  const calls = [];
  const reader = createSuperPdpSandboxReader({
    expectedCompanyId: company.id,
    getAccessToken: async () => 'fiction',
    request: async (url, options) => {
      assert.equal(options.method, 'GET');
      assert.equal(options.redirect, 'error');
      assert.equal(options.cache, 'no-store');
      assert.equal(new URL(url).origin, 'https://api.superpdp.tech');
      calls.push(new URL(url));
      const body = responses[calls.length - 1];
      assert.ok(body, 'unexpected request');
      return { ok: true, json: async () => body };
    },
  });
  return { calls, read: options => reader.readDocumentEvents({providerDocumentId:81, ...options}) };
}

test('reads events for the bound sandbox company, preserving codes and cursor', async () => {
  const f = fixture([company,invoice,{data:[event],has_after:true}]);
  assert.deepEqual(await f.read({afterId:32}),{
    events:[{providerEventId:37,code:'api:uploaded',occurredAt:event.created_at}],nextCursor:37,
  });
  assert.equal(f.calls[2].searchParams.get('starting_after_id'),'32');
  assert.equal(f.calls[2].searchParams.get('invoice_id'),'81');
});

test('refuses production, unclassified and unrelated companies before document access', async () => {
  for (const identity of [{...company,env:'production'}, {id:6}, {...company,id:9}]) {
    const f = fixture([identity]);
    await assert.rejects(f.read(),/SANDBOX_IDENTITY/);
    assert.equal(f.calls.length,1);
  }
});

test('checks issuer and outgoing document before fetching events', async () => {
  for (const mismatch of [{...invoice,company_id:8},{...invoice,id:82},{...invoice,direction:'in'}]) {
    const f = fixture([company,mismatch]);
    await assert.rejects(f.read(),/DOCUMENT_UNAVAILABLE/);
    assert.equal(f.calls.length,2);
  }
});

test('rejects inconsistent pagination and events; terminal empty page is legitimate', async () => {
  for (const page of [{data:[],has_after:true},{data:[event,event],has_after:false},
    {data:[{...event,invoice_id:82}],has_after:false},{data:[event],has_after:'false'}]) {
    await assert.rejects(fixture([company,invoice,page]).read(),/INVALID_(PAGE|EVENT)/);
  }
  assert.deepEqual(await fixture([company,invoice,{data:[],has_after:false}]).read(),{events:[],nextCursor:null});
});

test('validates input before requesting credentials and transport', async () => {
  const f = fixture([]);
  await assert.rejects(f.read({providerDocumentId:-1}),/INVALID_CURSOR_OR_DOCUMENT/);
  await assert.rejects(f.read({afterId:'17'}),/INVALID_CURSOR_OR_DOCUMENT/);
  assert.equal(f.calls.length,0);
});
