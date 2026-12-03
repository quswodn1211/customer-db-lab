import test from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES, createProject, projectStore } from '../src/projects.mjs';
import { parseProject, initialProject } from '../src/model.mjs';
import { createHold } from '../src/hold.mjs';
function memory(entries = []) {
  const map = new Map(entries);
  return { map, getAllKeys: async () => [...map.keys()], getItem: async k => map.get(k) ?? null, setItem: async (k,v) => { map.set(k,v); } };
}
test('every template validates and has its own project identity', () => {
  const projects = TEMPLATES.map(t => createProject(' 새 앱 ', t.id));
  projects.forEach(p => { assert.equal(p.name, '새 앱'); assert.deepEqual(parseProject(JSON.stringify(p)), p); });
  assert.equal(new Set(projects.map(p => p.id)).size, 3);
  assert.equal(projects[2].screens[0].widgets.length, 0);
  assert.throws(() => createProject(' ', 'basic'));
});
test('import creates a new app without overwriting the source identity', () => {
  const source = initialProject();
  const imported = createProject('복원한 앱', 'import', JSON.stringify(source));
  assert.notEqual(imported.id, source.id); assert.equal(imported.name, '복원한 앱');
  assert.deepEqual(imported.screens, source.screens);
});
test('saves are isolated, overwrite only their own ID, and survive restart', async () => {
  const storage = memory(), repo = projectStore(storage);
  const a = createProject('A', 'blank'), b = createProject('B', 'basic');
  await Promise.all([repo.save(a), repo.save(b)]);
  a.name = 'A 수정'; await repo.save(a);
  const { records } = await projectStore(storage).list();
  assert.equal(records.length, 2);
  assert.equal(records.find(r => r.project.id === a.id).project.name, 'A 수정');
  assert.equal(records.find(r => r.project.id === b.id).project.name, 'B');
});
test('legacy migration is idempotent and preserves legacy bytes', async () => {
  const old = JSON.stringify(initialProject());
  const storage = memory([['custom-app-studio.project.v1', old]]);
  const repo = projectStore(storage);
  assert.equal((await repo.list()).records.length, 1);
  assert.equal((await repo.list()).records.length, 1);
  assert.equal(storage.map.get('custom-app-studio.project.v1'), old);
});
test('failed save does not destroy a previous app and next save can recover', async () => {
  const storage = memory(), repo = projectStore(storage), p = createProject('원본', 'blank');
  await repo.save(p);
  const original = storage.setItem;
  storage.setItem = async () => { throw new Error('full'); };
  await assert.rejects(repo.save({ ...p, name: '실패' }));
  assert.equal((await repo.list()).records[0].project.name, '원본');
  storage.setItem = original;
  await repo.save({ ...p, name: '성공' });
  assert.equal((await repo.list()).records[0].project.name, '성공');
});
test('corrupt apps are preserved and do not hide readable apps', async () => {
  const storage = memory([['custom-app-studio.saved.v2.bad', '{broken']]);
  const repo = projectStore(storage); await repo.save(createProject('정상', 'basic'));
  const result = await repo.list(); assert.equal(result.records.length, 1); assert.equal(result.warnings.length, 1);
  assert.equal(storage.map.get('custom-app-studio.saved.v2.bad'), '{broken');
});
test('hold opens once, drag/release/unmount cancel it', () => {
  let pending, calls = 0;
  const hold = createHold(() => calls++, fn => { pending = fn; return 1; }, () => { pending = null; });
  hold.start(); hold.move(9,0); assert.equal(pending, null);
  hold.start(); hold.stop(); assert.equal(pending, null);
  hold.start(); hold.move(2,2); pending(); assert.equal(calls, 1);
  assert.equal(hold.move(20,0), true);
});
