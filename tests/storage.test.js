/**
 * storage.test.js — automated tests for SN_STORAGE.validateBackup,
 * SN_STORAGE.importAll, and SN_STORAGE.exportAll.
 *
 * Zero external dependencies — uses only Node built-ins.
 * Run with:  node tests/storage.test.js
 */

'use strict';

const assert = require('node:assert/strict');
const fs     = require('node:fs');
const path   = require('node:path');
const vm     = require('node:vm');

// ── Mock localStorage ─────────────────────────────────────────────────────────
const _store = new Map();
const mockLocalStorage = {
  getItem    : k       => _store.has(k) ? _store.get(k) : null,
  setItem    : (k, v)  => { _store.set(k, String(v)); },
  removeItem : k       => { _store.delete(k); },
  clear      : ()      => { _store.clear(); },
};

// ── Mock SN_DATA (minimal shape seedIfNeeded iterates) ───────────────────────
const mockSN_DATA = {
  courses: [
    {
      id: 'hindi',
      modules: [{ id: 'h-m1', lessons: [{ id: 'h-m1-l1' }] }],
    },
  ],
  assignments : [],
  messages    : [],
  events      : [],
};

// ── Load storage.js into an isolated vm context ───────────────────────────────
const ctx = vm.createContext({
  SN_DATA    : mockSN_DATA,
  localStorage: mockLocalStorage,
});

const storageSource = fs.readFileSync(
  path.join(__dirname, '../js/storage.js'), 'utf8'
);
// 'const SN_STORAGE' is block-scoped inside the script and won't appear on the
// context. Replace 'const SN_STORAGE' with a bare assignment so it lands on ctx.
vm.runInContext(storageSource.replace('const SN_STORAGE', 'SN_STORAGE'), ctx);

const {
  validateBackup, importAll, exportAll,
  getAssignments, getMessages, getSettings, getLessonMap,
} = ctx.SN_STORAGE;

// ── Test runner ───────────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err.message}`);
    failed++;
  }
}

// ── Fixtures ──────────────────────────────────────────────────────────────────

/** Returns a fresh deep-clone of a minimal valid backup. */
function validBackup() {
  return {
    app        : 'studynest',
    version    : 1,
    exportedAt : '2026-01-01T00:00:00.000Z',
    data: {
      assignments: [
        {
          id: 'a1', courseId: 'hindi', moduleId: 'h-m1',
          title: 'Test', description: 'Desc', due: '2026-11-01',
          points: 100, status: 'not-started', grade: null,
        },
      ],
      lessons : { 'h-m1-l1': { completed: false } },
      messages: [
        { id: 'msg1', from: 'Dr. Smith', course: 'Hindi',
          subject: 'Hi', body: 'Hello', date: '2026-01-01', read: false },
      ],
      settings: {
        studentName: 'Student', email: 'student@studynest.edu',
        theme: 'light', compactMode: false,
        notifyAssignments: true, notifyMessages: true, notifyGrades: true,
      },
    },
  };
}

/** Writes recognisable sentinel values into localStorage. */
function seedSentinels() {
  _store.set('sn_assignments', JSON.stringify([{ id: 'SENTINEL', points: 1, status: 'graded', grade: 1 }]));
  _store.set('sn_lessons',     JSON.stringify({ SENTINEL: { completed: true } }));
  _store.set('sn_messages',    JSON.stringify([{ id: 'SENTINEL' }]));
  _store.set('sn_settings',    JSON.stringify({ studentName: 'SENTINEL' }));
}

/** Returns true when the sentinel assignment is still in localStorage. */
function sentinelsIntact() {
  const raw = _store.get('sn_assignments');
  if (!raw) return false;
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) && parsed[0]?.id === 'SENTINEL';
}

// ═════════════════════════════════════════════════════════════════════════════
// SUITE 1 — validateBackup: structural checks
// ═════════════════════════════════════════════════════════════════════════════
console.log('\n── validateBackup: structural checks ───────────────────────────');

test('accepts a fully valid backup', () => {
  assert.doesNotThrow(() => validateBackup(validBackup()));
});

test('rejects null', () => {
  assert.throws(() => validateBackup(null), /Backup must be a JSON object/);
});

test('rejects an array at the top level', () => {
  assert.throws(() => validateBackup([]), /Backup must be a JSON object/);
});

test('rejects a plain string', () => {
  assert.throws(() => validateBackup('hello'), /Backup must be a JSON object/);
});

test('rejects wrong app name', () => {
  const b = validBackup(); b.app = 'otherapp';
  assert.throws(() => validateBackup(b), /Not a StudyNest backup/);
});

test('rejects missing app field', () => {
  const b = validBackup(); delete b.app;
  assert.throws(() => validateBackup(b), /Not a StudyNest backup/);
});

test('rejects version 2', () => {
  const b = validBackup(); b.version = 2;
  assert.throws(() => validateBackup(b), /Unsupported backup version/);
});

test('rejects version as string "1"', () => {
  const b = validBackup(); b.version = '1';
  assert.throws(() => validateBackup(b), /Unsupported backup version/);
});

test('rejects missing data field', () => {
  const b = validBackup(); delete b.data;
  assert.throws(() => validateBackup(b), /missing the data field/);
});

test('rejects data as an array', () => {
  const b = validBackup(); b.data = [];
  assert.throws(() => validateBackup(b), /missing the data field/);
});

test('rejects assignments as a plain object', () => {
  const b = validBackup(); b.data.assignments = {};
  assert.throws(() => validateBackup(b), /assignments must be an array/);
});

test('rejects messages as a plain object', () => {
  const b = validBackup(); b.data.messages = {};
  assert.throws(() => validateBackup(b), /messages must be an array/);
});

test('rejects lessons as an array', () => {
  const b = validBackup(); b.data.lessons = [];
  assert.throws(() => validateBackup(b), /lessons must be a plain object/);
});

test('rejects lessons as null', () => {
  const b = validBackup(); b.data.lessons = null;
  assert.throws(() => validateBackup(b), /lessons must be a plain object/);
});

test('rejects settings as an array', () => {
  const b = validBackup(); b.data.settings = [];
  assert.throws(() => validateBackup(b), /settings must be a plain object/);
});

test('accepts an empty assignments array', () => {
  const b = validBackup(); b.data.assignments = [];
  assert.doesNotThrow(() => validateBackup(b));
});

// ═════════════════════════════════════════════════════════════════════════════
// SUITE 2 — validateBackup: assignment item checks
// ═════════════════════════════════════════════════════════════════════════════
console.log('\n── validateBackup: assignment item validation ───────────────────');

test('rejects assignment with string points', () => {
  const b = validBackup(); b.data.assignments[0].points = 'fifty';
  assert.throws(() => validateBackup(b), /invalid assignment/);
});

test('rejects assignment with Infinity points', () => {
  const b = validBackup(); b.data.assignments[0].points = Infinity;
  assert.throws(() => validateBackup(b), /invalid assignment/);
});

test('rejects assignment with NaN points', () => {
  const b = validBackup(); b.data.assignments[0].points = NaN;
  assert.throws(() => validateBackup(b), /invalid assignment/);
});

test('rejects assignment with string grade', () => {
  const b = validBackup(); b.data.assignments[0].grade = 'A';
  assert.throws(() => validateBackup(b), /invalid assignment/);
});

test('rejects assignment with Infinity grade', () => {
  const b = validBackup(); b.data.assignments[0].grade = Infinity;
  assert.throws(() => validateBackup(b), /invalid assignment/);
});

test('accepts assignment with null grade (ungraded)', () => {
  const b = validBackup(); b.data.assignments[0].grade = null;
  assert.doesNotThrow(() => validateBackup(b));
});

test('accepts assignment with numeric grade 88', () => {
  const b = validBackup(); b.data.assignments[0].grade = 88;
  assert.doesNotThrow(() => validateBackup(b));
});

test('rejects status "hacked"', () => {
  const b = validBackup(); b.data.assignments[0].status = 'hacked';
  assert.throws(() => validateBackup(b), /invalid assignment/);
});

test('rejects status "pending"', () => {
  const b = validBackup(); b.data.assignments[0].status = 'pending';
  assert.throws(() => validateBackup(b), /invalid assignment/);
});

test('rejects status empty string', () => {
  const b = validBackup(); b.data.assignments[0].status = '';
  assert.throws(() => validateBackup(b), /invalid assignment/);
});

test('accepts all five valid statuses', () => {
  for (const status of ['not-started', 'in-progress', 'submitted', 'graded', 'late']) {
    const b = validBackup(); b.data.assignments[0].status = status;
    assert.doesNotThrow(() => validateBackup(b), `status "${status}" should be valid`);
  }
});

test('rejects assignment that is a bare string (not an object)', () => {
  const b = validBackup(); b.data.assignments = ['not-an-object'];
  assert.throws(() => validateBackup(b), /invalid assignment/);
});

test('rejects assignment that is null', () => {
  const b = validBackup(); b.data.assignments = [null];
  assert.throws(() => validateBackup(b), /invalid assignment/);
});

// ═════════════════════════════════════════════════════════════════════════════
// SUITE 3 — importAll: successful write
// ═════════════════════════════════════════════════════════════════════════════
console.log('\n── importAll: successful write ──────────────────────────────────');

test('writes all four localStorage keys on a valid backup', () => {
  _store.clear();
  importAll(validBackup());
  assert.ok(_store.has('sn_assignments'), 'sn_assignments written');
  assert.ok(_store.has('sn_lessons'),     'sn_lessons written');
  assert.ok(_store.has('sn_messages'),    'sn_messages written');
  assert.ok(_store.has('sn_settings'),    'sn_settings written');
});

test('restores correct assignment data', () => {
  _store.clear();
  importAll(validBackup());
  const a = getAssignments();
  assert.equal(a.length, 1);
  assert.equal(a[0].id, 'a1');
  assert.equal(a[0].points, 100);
  assert.equal(a[0].status, 'not-started');
  assert.equal(a[0].grade, null);
});

test('restores correct settings', () => {
  _store.clear();
  importAll(validBackup());
  const s = getSettings();
  assert.equal(s.studentName, 'Student');
  assert.equal(s.theme, 'light');
});

test('restores correct messages', () => {
  _store.clear();
  importAll(validBackup());
  const m = getMessages();
  assert.equal(m.length, 1);
  assert.equal(m[0].id, 'msg1');
  assert.equal(m[0].read, false);
});

test('restores correct lesson map', () => {
  _store.clear();
  importAll(validBackup());
  const l = getLessonMap();
  // Objects returned through the vm context are cross-realm; compare via JSON.
  assert.equal(JSON.stringify(l['h-m1-l1']), JSON.stringify({ completed: false }));
});

// ═════════════════════════════════════════════════════════════════════════════
// SUITE 4 — importAll: failed import leaves existing data unchanged
// ═════════════════════════════════════════════════════════════════════════════
console.log('\n── importAll: failed import leaves data unchanged ───────────────');

test('invalid status does not change existing data', () => {
  seedSentinels();
  const b = validBackup(); b.data.assignments[0].status = 'invalid-status';
  try { importAll(b); } catch { /* expected */ }
  assert.ok(sentinelsIntact(), 'sentinel data must still be present');
});

test('wrong app name does not change existing data', () => {
  seedSentinels();
  const b = validBackup(); b.app = 'other';
  try { importAll(b); } catch { /* expected */ }
  assert.ok(sentinelsIntact());
});

test('wrong version does not change existing data', () => {
  seedSentinels();
  const b = validBackup(); b.version = 99;
  try { importAll(b); } catch { /* expected */ }
  assert.ok(sentinelsIntact());
});

test('invalid points do not change existing data', () => {
  seedSentinels();
  const b = validBackup(); b.data.assignments[0].points = 'bad';
  try { importAll(b); } catch { /* expected */ }
  assert.ok(sentinelsIntact());
});

test('invalid grade does not change existing data', () => {
  seedSentinels();
  const b = validBackup(); b.data.assignments[0].grade = 'A+';
  try { importAll(b); } catch { /* expected */ }
  assert.ok(sentinelsIntact());
});

test('lessons as wrong type does not change existing data', () => {
  seedSentinels();
  const b = validBackup(); b.data.lessons = 'not-an-object';
  try { importAll(b); } catch { /* expected */ }
  assert.ok(sentinelsIntact());
});

test('missing data field does not change existing data', () => {
  seedSentinels();
  const b = validBackup(); delete b.data;
  try { importAll(b); } catch { /* expected */ }
  assert.ok(sentinelsIntact());
});

// ═════════════════════════════════════════════════════════════════════════════
// SUITE 5 — exportAll
// ═════════════════════════════════════════════════════════════════════════════
console.log('\n── exportAll ────────────────────────────────────────────────────');

test('export produces correct app field', () => {
  _store.clear(); importAll(validBackup());
  assert.equal(exportAll().app, 'studynest');
});

test('export produces correct version field', () => {
  _store.clear(); importAll(validBackup());
  assert.equal(exportAll().version, 1);
});

test('export includes all four data keys', () => {
  _store.clear(); importAll(validBackup());
  const { data } = exportAll();
  assert.ok('assignments' in data, 'assignments missing');
  assert.ok('lessons'     in data, 'lessons missing');
  assert.ok('messages'    in data, 'messages missing');
  assert.ok('settings'    in data, 'settings missing');
});

test('exportedAt is a valid ISO date string', () => {
  _store.clear(); importAll(validBackup());
  assert.ok(!isNaN(Date.parse(exportAll().exportedAt)));
});

test('export → import round-trip preserves assignment data', () => {
  _store.clear();
  importAll(validBackup());
  const exported = exportAll();

  // Wipe the store to prove import restores it
  _store.set('sn_assignments', JSON.stringify([]));
  assert.equal(getAssignments().length, 0, 'store should be empty after wipe');

  importAll(exported);
  assert.equal(getAssignments().length, 1, 'should be restored after re-import');
  assert.equal(getAssignments()[0].id, 'a1');
});

test('exported backup passes validateBackup', () => {
  _store.clear(); importAll(validBackup());
  assert.doesNotThrow(() => validateBackup(exportAll()));
});

// ═════════════════════════════════════════════════════════════════════════════
// Summary
// ═════════════════════════════════════════════════════════════════════════════
const total = passed + failed;
console.log(`\n${'─'.repeat(60)}`);
console.log(`  ${total} tests: ${passed} passed, ${failed} failed`);
console.log('─'.repeat(60));
if (failed > 0) process.exit(1);
