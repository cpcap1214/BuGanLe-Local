import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyLibraryAction } from '../lib/resume/library-actions.ts';
import { blankDocument } from '../lib/resume/types.ts';

const source = () => {
  const document = blankDocument();
  document.title = 'Original';
  document.resume.summary = 'Updated on another device';
  document.base.skills = 'SQL';
  document.job.company = 'Acme';
  document.theme = 'classic';
  return { id: 'one', revision: 8, document };
};
test('renaming uses the latest document and preserves concurrent content; a later conflict is not retried', async () => {
  const latest = source();
  const conflict = new Error('409');
  let writes = 0;
  const api = {
    get: async () => latest,
    save: async (id, revision, document) => {
      writes++;
      assert.equal(id, 'one');
      assert.equal(revision, 8);
      assert.deepEqual(document, { ...latest.document, title: 'New name' });
      throw conflict;
    },
  };
  await assert.rejects(
    applyLibraryAction(api, { type: 'rename', id: 'one', title: ' New name ' }),
    (e) => e === conflict,
  );
  assert.equal(writes, 1);
  assert.equal(latest.document.title, 'Original');
});
test('invalid names do not issue writes, and an unchanged name makes no new revision', async () => {
  let reads = 0;
  const latest = source();
  const api = {
    get: async () => {
      reads++;
      return latest;
    },
    save: () => assert.fail('unexpected save'),
  };
  for (const title of ['   ', 'a'.repeat(301)])
    await assert.rejects(
      applyLibraryAction(api, { type: 'rename', id: 'one', title }),
    );
  assert.equal(reads, 0);
  assert.deepEqual(
    await applyLibraryAction(api, {
      type: 'rename',
      id: 'one',
      title: 'Original',
    }),
    { type: 'saved', saved: latest },
  );
});
test('copy retains all latest content and settings, creates a separate document and bounds a Unicode title', async () => {
  const latest = source();
  latest.document.title = '履'.repeat(300);
  const result = await applyLibraryAction(
    {
      get: async () => latest,
      create: async (document) => {
        assert.notEqual(document, latest.document);
        assert.deepEqual(
          { ...document, title: latest.document.title },
          latest.document,
        );
        assert.equal([...document.title].length, 300);
        assert.ok(document.title.endsWith('（副本）'));
        return { id: 'copy', revision: 1, document };
      },
    },
    { type: 'duplicate', id: 'one' },
  );
  assert.equal(result.saved.id, 'copy');
  assert.equal(result.saved.revision, 1);
  assert.equal(latest.revision, 8);
  assert.equal(latest.document.title.length, 300);
});
test('delete sends the confirmed revision and preserves a rejection for the dialog', async () => {
  const command = { type: 'delete', id: 'one', revision: 8 };
  let calls = 0;
  const api = {
    remove: async (id, revision) => {
      calls++;
      assert.equal(id, 'one');
      assert.equal(revision, 8);
      throw new Error('changed');
    },
  };
  await assert.rejects(applyLibraryAction(api, command), /changed/);
  assert.equal(calls, 1);
  assert.deepEqual(
    await applyLibraryAction({ remove: async () => ({ ok: true }) }, command),
    { type: 'deleted', id: 'one' },
  );
});

test('duplicating a batch result creates an independent resume outside the batch', async () => {
  const document = { ...blankDocument(), job_set_key: '2027-internships', batch_id: 'batch-one', batch_pending: false, batch_status: 'succeeded', batch_error: '' };
  let created;
  await applyLibraryAction({
    get: async () => ({ id: 'batch-item', revision: 2, document }),
    create: async value => { created = value; return { id: 'independent', revision: 1, document: value }; },
  }, { type: 'duplicate', id: 'batch-item' });
  assert.equal(created.batch_id, undefined);
  assert.equal(created.job_set_key, undefined);
  assert.deepEqual(created.resume, document.resume);
  assert.equal(document.batch_id, 'batch-one');
});
