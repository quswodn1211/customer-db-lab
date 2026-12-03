import test from 'node:test';
import assert from 'node:assert/strict';
import { initialProject, widget, fit, updateWidget, removeScreen, parseProject, isSafeUrl } from '../src/model.mjs';
test('project including image and actions survives JSON backup', () => {
  const p = initialProject();
  p.screens[0].widgets[2].uri = 'data:image/png;base64,aGVsbG8=';
  assert.deepEqual(parseProject(JSON.stringify(p)), p);
});
test('movement and resize stay inside the artboard', () => {
  const w = fit(widget('button'), { x: -10, y: 1000, width: 900, height: 900 });
  assert.equal(w.x, 0); assert.equal(w.y, 0); assert.equal(w.width, 360); assert.equal(w.height, 640);
});
test('updates only affect the target widget and do not mutate source', () => {
  const p = initialProject(), s = p.screens[0], w = s.widgets[0];
  const next = updateWidget(p, s.id, w.id, { text: '수정' });
  assert.equal(next.screens[0].widgets[0].text, '수정'); assert.notEqual(w.text, '수정');
  assert.equal(next.screens[0].widgets[1], s.widgets[1]);
});
test('deleting a screen clears references, preserving the last screen', () => {
  const p = initialProject(); p.screens.push({ id: 'second', name: '다음', background: '#ffffff', widgets: [] });
  p.screens[0].widgets[3].action = { type: 'navigate', value: 'second' };
  const next = removeScreen(p, 'second');
  assert.equal(next.screens[0].widgets[3].action.type, 'none');
  assert.equal(removeScreen(next, next.screens[0].id), next);
});
test('imports reject duplicate IDs, missing targets, and dangerous links', () => {
  for (const change of [p => p.screens.push(p.screens[0]),
    p => p.screens[0].widgets[0].action = { type: 'navigate', value: 'missing' },
    p => p.screens[0].widgets[0].action = { type: 'url', value: 'javascript:alert(1)' },
    p => p.screens[0].widgets[0].uri = 'file:///secret',
    p => p.screens[0].widgets[0].x = null]) {
    const p = initialProject(); change(p); assert.throws(() => parseProject(JSON.stringify(p)));
  }
});
test('web actions accept only http(s)', () => {
  assert.equal(isSafeUrl('https://example.com'), true);
  for (const url of ['javascript:alert(1)', 'file:///tmp/a', 'not a url', 'data:text/html,x']) assert.equal(isSafeUrl(url), false);
});
