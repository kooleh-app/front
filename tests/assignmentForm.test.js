import test from 'node:test';
import assert from 'node:assert/strict';
import { assignmentForm, assignmentPayload } from '../src/utils/assignmentForm.js';

test('editing preserves the server deadline precision when the field was not changed', () => {
  const task = { ends_at: '2026-11-03T08:25:46.123Z', kind: 'homework' };
  const payload = assignmentPayload({ ...assignmentForm(task), title: '  تکلیف  ', description: '' }, task);
  assert.deepEqual(payload, {
    title: 'تکلیف',
    description: '',
    kind: 'homework',
    subject: null,
  });
});

test('creation converts the local deadline and sends the group; edits can clear the deadline', () => {
  const form = { title: 'تکلیف', description: 'توضیح', group: '7', kind: 'homework', subject: '', due_date: '۱۴۰۵/۰۸/۱۲', due_time: '12:30' };
  assert.deepEqual(assignmentPayload(form), {
    title: form.title,
    description: form.description,
    kind: 'homework',
    subject: null,
    group: 7,
    due_date: '2026-11-03',
    due_time: '12:30',
  });
  const edit = assignmentPayload({ ...form, due_date: '', due_time: '' }, { ends_at: '2026-11-03T08:25:00Z' });
  assert.equal(edit.ends_at, null);
  assert.equal('group' in edit, false);
});
