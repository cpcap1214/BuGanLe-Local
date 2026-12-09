import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportDocument, downloadName } from '../lib/resume/document.ts';
import { blankDocument } from '../lib/resume/types.ts';
import { safeResumeReturn } from '../lib/resume/auth-return.ts';

test('export and download select the same version without overwriting the draft', () => {
  const d = blankDocument(); d.base.name = 'Base'; d.resume.name = 'Tailored';
  d.job.company = 'Acme/Inc';
  assert.equal(exportDocument(d, 'base').resume.name, 'Base');
  assert.equal(exportDocument(d, 'tailored').resume.name, 'Tailored');
  assert.equal(d.resume.name, 'Tailored');
  assert.equal(downloadName(d, 'base'), 'Base_Acme-Inc_base.pdf');
});

test('login return only allows a same-site resume route', () => {
  assert.equal(safeResumeReturn('/resume?job=123'), '/resume?job=123');
  for (const value of ['//evil.example/resume','https://evil.example/resume','/app','javascript:alert(1)','/resume/../app']) {
    assert.equal(safeResumeReturn(value), null);
  }
});

test('single resume migration preserves edited content and recovers base-only legacy records', async () => {
  const { singleResumeDocument } = await import('../lib/resume/document.ts');
  const d = blankDocument();
  delete d.single_content;
  d.base.name = 'Legacy';
  const recovered = singleResumeDocument(d);
  assert.equal(recovered.resume.name, 'Legacy');
  assert.equal(d.resume.name, '');
  d.resume.name = 'Current';
  const migrated = singleResumeDocument(d);
  assert.equal(migrated.resume.name, 'Current');
  assert.equal(exportDocument(migrated).resume.name, 'Current');
  assert.equal(downloadName(migrated), 'Current_Resume.pdf');
  migrated.resume = blankDocument().resume;
  assert.equal(singleResumeDocument(migrated).resume.name, '');
});
