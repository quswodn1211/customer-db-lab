import test from 'node:test';
import assert from 'node:assert/strict';
import { viewport } from '../src/viewport.mjs';
test('preview fills tall and landscape viewports with bounded text scale', () => {
  for (const [width,height] of [[360,640],[390,844],[844,390],[1,1]]) {
    const v=viewport(width,height);
    assert.equal(360*v.x,width); assert.equal(640*v.y,height);
    assert.equal(v.text,Math.min(v.x,v.y));
  }
});
test('zero size during layout does not create invalid dimensions', () => {
  const v=viewport(0,0);
  assert.ok(Number.isFinite(v.x) && v.x>0 && Number.isFinite(v.y) && v.y>0);
});
