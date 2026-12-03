export const WIDTH = 360;
export const HEIGHT = 640;
export const TYPES = ['text', 'button', 'image', 'box'];
export const ACTIONS = ['none', 'navigate', 'message', 'url'];
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export function fit(widget, patch = {}) {
  const w = { ...widget, ...patch };
  w.width = clamp(Number(w.width) || 40, 24, WIDTH);
  w.height = clamp(Number(w.height) || 40, 24, HEIGHT);
  w.x = clamp(Number(w.x) || 0, 0, WIDTH - w.width);
  w.y = clamp(Number(w.y) || 0, 0, HEIGHT - w.height);
  w.fontSize = clamp(Number(w.fontSize) || 16, 8, 72);
  w.radius = clamp(Number(w.radius) || 0, 0, 100);
  return w;
}
export function widget(type, y = 40) {
  if (!TYPES.includes(type)) throw new Error('지원하지 않는 위젯입니다.');
  return fit({ id: uid(), type, x: 24, y, width: 312, height: type === 'image' ? 160 : 56,
    text: type === 'button' ? '버튼' : type === 'text' ? '텍스트를 입력하세요' : '',
    color: type === 'button' ? '#ffffff' : '#17243b',
    background: type === 'button' ? '#6554e8' : type === 'text' ? '#ffffff' : '#e9e6ff',
    fontSize: 18, radius: 14, uri: '', action: { type: 'none', value: '' } });
}
export function initialProject() {
  const title = { ...widget('text', 48), text: '나만의 작은 앱', fontSize: 28, height: 48 };
  const subtitle = { ...widget('text', 100), text: '위젯을 선택해 자유롭게 바꿔보세요.', fontSize: 15 };
  const photo = { ...widget('image', 176), height: 200 };
  const button = { ...widget('button', 408), text: '시작하기', action: { type: 'message', value: '첫 번째 앱에 오신 것을 환영합니다!' } };
  return { schemaVersion: 1, id: uid(), name: '나의 첫 번째 앱', screens: [
    { id: uid(), name: '홈', background: '#ffffff', widgets: [title, subtitle, photo, button] }
  ] };
}
export function updateWidget(project, screenId, id, patch) {
  return { ...project, screens: project.screens.map(s => s.id === screenId ? {
    ...s, widgets: s.widgets.map(w => w.id === id ? fit(w, patch) : w)
  } : s) };
}
export function removeScreen(project, id) {
  if (project.screens.length <= 1) return project;
  return { ...project, screens: project.screens.filter(s => s.id !== id).map(s => ({ ...s,
    widgets: s.widgets.map(w => w.action.type === 'navigate' && w.action.value === id
      ? { ...w, action: { type: 'none', value: '' } } : w) })) };
}
export function isSafeUrl(value) {
  try { return ['https:', 'http:'].includes(new URL(value).protocol); } catch { return false; }
}
export function parseProject(raw) {
  if (typeof raw !== 'string' || raw.length > 12000000) throw new Error('파일 크기가 너무 큽니다.');
  const p = JSON.parse(raw);
  const fail = () => { throw new Error('올바른 스튜디오 프로젝트가 아닙니다.'); };
  if (!p || p.schemaVersion !== 1 || typeof p.id !== 'string' || typeof p.name !== 'string'
    || !Array.isArray(p.screens) || !p.screens.length || p.screens.length > 50) fail();
  const ids = new Set();
  const unique = id => { if (typeof id !== 'string' || !id || ids.has(id)) fail(); ids.add(id); };
  const color = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  p.screens.forEach(s => {
    unique(s.id);
    if (typeof s.name !== 'string' || !color(s.background) || !Array.isArray(s.widgets) || s.widgets.length > 200) fail();
    s.widgets.forEach(w => {
      unique(w.id);
      if (!TYPES.includes(w.type) || !color(w.color) || !color(w.background)
        || typeof w.text !== 'string' || typeof w.uri !== 'string'
        || !['x','y','width','height','fontSize','radius'].every(k => Number.isFinite(w[k]))
        || !w.action || !ACTIONS.includes(w.action.type) || typeof w.action.value !== 'string') fail();
      if (w.uri && !isSafeUrl(w.uri) && !/^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(w.uri)) fail();
      if (w.action.type === 'url' && !isSafeUrl(w.action.value)) fail();
      Object.assign(w, fit(w));
    });
  });
  p.screens.forEach(s => s.widgets.forEach(w => {
    if (w.action.type === 'navigate' && !p.screens.some(t => t.id === w.action.value)) fail();
  }));
  return p;
}
