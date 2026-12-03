import { initialProject, parseProject, uid, widget } from './model.mjs';

export const TEMPLATES = [
  { id: 'basic', name: '기본 소개', description: '제목, 이미지, 시작 버튼으로 간단하게' },
  { id: 'shop', name: '매장 안내', description: '매장 소개와 안내 화면을 함께' },
  { id: 'blank', name: '빈 화면', description: '아무것도 없는 캔버스에서 시작' },
];
export function createProject(name, template, backup) {
  const title = name.trim();
  if (!title || title.length > 60) throw new Error('앱 제목을 1~60자로 입력해주세요.');
  if (!backup && !TEMPLATES.some(t => t.id === template)) throw new Error('템플릿을 선택해주세요.');
  const p = backup ? parseProject(backup) : initialProject();
  p.id = uid(); p.name = title;
  if (!backup && template === 'blank') p.screens[0].widgets = [];
  if (!backup && template === 'shop') {
    const info = { id: uid(), name: '이용 안내', background: '#ffffff', widgets: [
      { ...widget('text', 60), text: '우리 매장 이용 안내', fontSize: 26 },
      { ...widget('text', 150), text: '영업시간과 위치를 입력하세요.', fontSize: 17 },
      { ...widget('button', 260), text: '처음으로', action: { type: 'navigate', value: p.screens[0].id } },
    ] };
    p.screens[0].widgets[0].text = title;
    p.screens[0].widgets[1].text = '우리 매장에 오신 것을 환영합니다.';
    p.screens[0].widgets[3].text = '매장 안내 보기';
    p.screens[0].widgets[3].action = { type: 'navigate', value: info.id };
    p.screens.push(info);
  }
  return p;
}

// Each saved app has its own key: a large image in one app cannot enlarge all rows.
const PREFIX = 'custom-app-studio.saved.v2.';
const LEGACY = 'custom-app-studio.project.v1';
export function projectStore(storage) {
  let queue = Promise.resolve();
  async function list() {
    const keys = (await storage.getAllKeys()).filter(k => k.startsWith(PREFIX));
    const records = [], warnings = [];
    for (const key of keys) {
      try {
        const record = JSON.parse(await storage.getItem(key));
        record.project = parseProject(JSON.stringify(record.project));
        if (key !== PREFIX + record.project.id || typeof record.savedAt !== 'string') throw new Error();
        records.push(record);
      } catch { warnings.push('읽을 수 없는 저장 앱이 있습니다. 원본은 유지했습니다.'); }
    }
    // Keep v1 unchanged as a recovery source; migrate only when its ID is absent.
    const old = await storage.getItem(LEGACY);
    if (old) {
      try {
        const p = parseProject(old);
        if (!keys.includes(PREFIX + p.id)) records.push(await save(p));
      } catch { warnings.push('이전 버전 앱을 가져오지 못했습니다. 기존 데이터는 유지했습니다.'); }
    }
    return { records: records.sort((a,b) => b.savedAt.localeCompare(a.savedAt)), warnings };
  }
  function save(project) {
    const payload = JSON.stringify(project);
    let p;
    try {
      p = parseProject(payload);
      if (!p.name.trim()) throw new Error('앱 제목을 입력해주세요.');
      if (payload.length > 1500000) throw new Error('저장 용량을 초과했습니다. 이미지 크기를 줄여주세요.');
    } catch (e) { return Promise.reject(e); }
    const record = { project: p, savedAt: new Date().toISOString() };
    const task = queue.catch(() => {}).then(async () => {
      await storage.setItem(PREFIX + p.id, JSON.stringify(record));
      return record;
    });
    queue = task;
    return task;
  }
  return { list, save };
}
