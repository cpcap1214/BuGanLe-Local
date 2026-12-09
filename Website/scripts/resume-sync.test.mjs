import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankDocument } from '../lib/resume/types.ts';
import { sameDocument, reconcileResume, retainDraft, recoverDraft, recoverMissingDraft, clearSavedDrafts, clearRecovery, discardDraft } from '../lib/resume/sync.ts';
import { createResumeTransport, ResumeApiError, retryableSaveError } from '../lib/resume/transport.ts';

const doc = (title) => ({ ...blankDocument(), title });
const saved = (revision = 1, title = 'Original') => ({ id: 'resume-1', revision, document: doc(title) });

test('an unchanged API roundtrip settles autosave despite defaults and object key order', () => {
  const draft = doc('Saved');
  draft.job = { company: 'Example', title: 'Engineer', id: '', url: '', description: '' };
  const response = { ...draft, job: { id: '', title: 'Engineer', company: 'Example', description: '', url: '' },
    layout: null, review_resume: null, review_original: null, review_decisions: {} };
  assert.equal(sameDocument(draft, response), true);
  const record = { id: 'resume-1', revision: 2, document: response };
  assert.equal(reconcileResume(saved(), draft, record), 'acknowledge');
  const storage = new Storage();
  retainDraft(storage, 'owner', 'tab', record, draft);
  assert.equal(storage.length, 0);
  assert.equal(sameDocument(draft, { ...response, title: 'Saved ' }), false);
  assert.equal(sameDocument(draft, { ...response, review_decisions: { bullet: false } }), false);
  assert.equal(sameDocument(draft, { ...response, layout: { header_alignment: 'left', margins: 'normal' } }), false);
  const ordered = { ...draft, notes: ['first', 'second'] };
  assert.equal(sameDocument(ordered, { ...ordered, notes: ['second', 'first'] }), false);
});
class Storage {
  values = new Map();
  get length() { return this.values.size; }
  key(i) { return [...this.values.keys()][i] ?? null; }
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, value); }
  removeItem(key) { this.values.delete(key); }
}

test('remote updates replace clean drafts, but never edits made during the request', () => {
  const base = saved(), remote = saved(2, 'Other device');
  assert.equal(reconcileResume(base, base.document, remote), 'replace');
  assert.equal(reconcileResume(base, doc('My latest typing'), remote), 'conflict');
  assert.equal(reconcileResume(remote, doc('Typing'), base), 'unchanged');
  assert.equal(reconcileResume(base, doc('Typing'), base), 'unchanged');
  assert.equal(reconcileResume(base, doc('Typing'), null), 'deleted');
});

test('a successful save with a lost response is acknowledged without a false conflict', () => {
  const remote = saved(2, 'Saved but response lost');
  assert.equal(reconcileResume(saved(), remote.document, remote), 'acknowledge');
});

test('unsynced drafts survive a new editor and remain isolated by account and service mode', () => {
  const storage = new Storage(), base = saved();
  retainDraft(storage, 'production:alice', 'old-tab', base, doc('Offline edits'));
  const restored = recoverDraft(storage, 'production:alice', base, 'new-tab');
  assert.equal(restored.document.title, 'Offline edits');
  assert.equal(restored.revision, 1);
  assert.equal(recoverDraft(storage, 'production:bob', base, 'new-tab'), null);
  assert.equal(recoverDraft(storage, 'local:alice', base, 'new-tab'), null);
  assert.equal(recoverDraft(storage, 'production:alice', { ...base, id: 'other-resume' }, 'new-tab'), null);
});

test('each tab keeps its own backup; acknowledging one must not erase another edit', () => {
  const storage = new Storage(), base = saved();
  retainDraft(storage, 'alice', 'a', base, doc('A'));
  retainDraft(storage, 'alice', 'b', base, doc('B'));
  assert.equal(recoverDraft(storage, 'alice', base, 'a').document.title, 'A');
  clearSavedDrafts(storage, 'alice', saved(2, 'A'));
  assert.equal(storage.length, 1);
  assert.equal(recoverDraft(storage, 'alice', base, 'b').document.title, 'B');
  discardDraft(storage, 'alice', base.id, 'a');
  assert.equal(storage.length, 1);
});

test('recovery resolution does not delete a newer write to the same backup', () => {
  const storage = new Storage(), base = saved();
  retainDraft(storage, 'alice', 'a', base, doc('Before request'));
  const old = recoverDraft(storage, 'alice', base, 'a');
  retainDraft(storage, 'alice', 'a', base, doc('Typing during request'));
  clearRecovery(storage, old);
  assert.equal(recoverDraft(storage, 'alice', base, 'a').document.title, 'Typing during request');
});

test('reloading a conflicting backup retains its old revision until explicitly resolved', () => {
  const storage = new Storage(), remote = saved(2, 'Other device');
  retainDraft(storage, 'alice', 'a', saved(), doc('My offline edits'));
  const recovery = recoverDraft(storage, 'alice', remote, 'b');
  assert.notEqual(recovery.revision, remote.revision);
  retainDraft(storage, 'alice', 'b', { ...remote, revision: recovery.revision }, recovery.document);
  assert.equal(recoverDraft(storage, 'alice', remote, 'b').revision, 1);
});

test('corrupt backups do not prevent loading; clean documents do not leave backups', () => {
  const storage = new Storage(), base = saved();
  storage.setItem('resume-draft:v1:alice:resume-1:broken', '{');
  assert.equal(recoverDraft(storage, 'alice', base, 'a'), null);
  retainDraft(storage, 'alice', 'a', base, doc('Typing'));
  retainDraft(storage, 'alice', 'a', base, base.document);
  assert.equal(recoverDraft(storage, 'alice', base, 'a'), null);
});

test('a backup remains recoverable after another device deletes its server document', () => {
  const storage = new Storage(), base = saved();
  retainDraft(storage, 'alice', 'a', base, doc('Offline while deleted remotely'));
  assert.equal(recoverMissingDraft(storage, 'alice', [base.id]), null);
  assert.equal(recoverMissingDraft(storage, 'alice', []).document.title, 'Offline while deleted remotely');
  assert.equal(recoverMissingDraft(storage, 'alice', [], 'different-id'), null);
  assert.equal(recoverMissingDraft(storage, 'bob', []), null);
});

const session = (id = 'alice', token = 'test-token') => ({ user: { id }, access_token: token });
const result = (value) => ({ data: { session: value } });
const auth = (value = session()) => ({ getSession: async () => result(value), refreshSession: async () => result(value) });
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const isAuthError = e => e instanceof ResumeApiError && e.status === 401;

test('requests use the bound account token and disable cached private responses', async () => {
  let observed;
  const transport = createResumeTransport(auth(), async (_, init) => { observed = init; return new Response('{}'); });
  transport.bind('alice');
  await transport.fetch('/documents', { headers: { Authorization: 'forged', 'Content-Type': 'application/json' } });
  assert.equal(observed.headers.get('authorization'), 'Bearer test-token');
  assert.equal(observed.headers.get('content-type'), 'application/json');
  assert.equal(observed.cache, 'no-store');
});

test('expired tokens refresh once and retry the rejected request under the same identity', async () => {
  let refreshes = 0; const tokens = [];
  const transport = createResumeTransport({ ...auth(), refreshSession: async () => { refreshes++; return result(session('alice', 'refreshed')); } }, async (_, init) => {
    tokens.push(init.headers.get('authorization'));
    return new Response('{}', { status: tokens.length === 1 ? 401 : 200 });
  });
  transport.bind('alice');
  assert.equal((await transport.fetch('/documents')).status, 200);
  assert.equal(refreshes, 1);
  assert.deepEqual(tokens, ['Bearer test-token', 'Bearer refreshed']);
});

test('a changed account during session lookup cannot send the previous account draft', async () => {
  const pending = deferred(); let calls = 0;
  const transport = createResumeTransport({ ...auth(), getSession: () => pending.promise }, async () => { calls++; return new Response('{}'); });
  transport.bind('alice');
  const request = transport.fetch('/documents', { method: 'PUT', body: '{}' });
  transport.bind('bob'); pending.resolve(result(session('bob')));
  await assert.rejects(request, isAuthError);
  assert.equal(calls, 0);
});

test('account invalidation rejects an in-flight response instead of displaying private data', async () => {
  const pending = deferred(), started = deferred();
  const transport = createResumeTransport(auth(), () => { started.resolve(); return pending.promise; });
  transport.bind('alice'); const request = transport.fetch('/documents');
  await started.promise; transport.invalidate(); pending.resolve(new Response('{}'));
  await assert.rejects(request, isAuthError);
});

test('refresh cannot switch accounts, loop forever, or retry ambiguous network writes', async () => {
  let calls = 0;
  const switched = createResumeTransport({ ...auth(), refreshSession: async () => result(session('bob')) }, async () => { calls++; return new Response('{}', { status: 401 }); });
  switched.bind('alice'); await assert.rejects(switched.fetch('/documents'), isAuthError); assert.equal(calls, 1);
  calls = 0;
  const rejected = createResumeTransport(auth(), async () => { calls++; return new Response('{}', { status: 401 }); });
  rejected.bind('alice'); assert.equal((await rejected.fetch('/documents')).status, 401); assert.equal(calls, 2);
  calls = 0;
  const offline = createResumeTransport(auth(), async () => { calls++; throw new TypeError('Offline'); });
  offline.bind('alice'); await assert.rejects(offline.fetch('/documents', { method: 'POST' }), retryableSaveError); assert.equal(calls, 1);
  assert.equal(retryableSaveError(new ResumeApiError('Conflict', 409)), false);
  assert.equal(retryableSaveError(new ResumeApiError('Invalid document', 422)), false);
  assert.equal(retryableSaveError(new ResumeApiError('Busy', 503)), true);
});

test('batch API defaults do not create a false unsaved edit', () => {
  const draft = blankDocument();
  const remote = { ...draft, job_set_key: '', batch_id: '', batch_status: '', batch_pending: false, batch_error: '' };
  assert.equal(sameDocument(draft, remote), true);
  assert.equal(sameDocument(draft, { ...remote, batch_id: 'new-batch' }), false);
});

test('Set saves and batch polling share an account binding without canceling each other', async () => {
  const pending = deferred(), started = deferred();
  const transport = createResumeTransport(auth(), () => { started.resolve(); return pending.promise; });
  transport.bind('alice');
  const request = transport.fetch('/batches');
  await started.promise;
  transport.bind('alice');
  pending.resolve(new Response('{}'));
  assert.equal((await request).status, 200);
});

test('signing out and rebinding the same account still rejects the old response', async () => {
  const pending = deferred(), started = deferred();
  const transport = createResumeTransport(auth(), () => { started.resolve(); return pending.promise; });
  transport.bind('alice');
  const request = transport.fetch('/job-sets');
  await started.promise;
  transport.invalidate(); transport.bind('alice');
  pending.resolve(new Response('{}'));
  await assert.rejects(request, isAuthError);
});
