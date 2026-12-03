import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, StyleSheet, useWindowDimensions,
  PanResponder, Image, Modal, Linking, StatusBar, Platform, AppState, Keyboard } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { NavigationBar } from 'expo-navigation-bar';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { viewport } from './src/viewport.mjs';
import { publishingClient, normalizeServer, makeRequestId } from './src/publishing.mjs';
import TransferNotice from './src/TransferNotice';
import ServicePanel from './src/ServicePanel';
import { WIDTH, HEIGHT, uid, widget, fit, initialProject, updateWidget, removeScreen, parseProject, isSafeUrl } from './src/model.mjs';

import { TEMPLATES, createProject, projectStore } from './src/projects.mjs';
import { createHold } from './src/hold.mjs';
const repository = projectStore(AsyncStorage);
const names = { text: '텍스트', button: '버튼', image: '이미지', box: '박스' };
const colors = ['#6554e8', '#17243b', '#ffffff', '#e9e6ff', '#10a891', '#ffbd66', '#ef6575'];
function Button({ children, onPress, active, disabled, danger }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={[styles.button, active && styles.active, disabled && { opacity: .35 }, danger && { backgroundColor: '#fff0f1' }]}>
    <Text style={[styles.buttonText, active && { color: '#fff' }, danger && { color: '#b32e43' }]}>{children}</Text>
  </Pressable>;
}
function InlineNotice({ message, dismiss }) {
  if (!message) return null;
  return <View style={{ padding: 16, backgroundColor: '#fff0f1', borderRadius: 12, margin: 12 }}>
    <Text accessibilityRole="alert" style={{ color: '#922b3e', marginBottom: 8 }}>{message}</Text>
    <Button onPress={dismiss}>확인</Button>
  </View>;
}
function Field({ label, value, onChange, numeric = false }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return <View style={{ marginBottom: 12, flexGrow: 1 }}><Text style={styles.label}>{label}</Text>
    <TextInput accessibilityLabel={label} style={styles.input} value={draft} keyboardType={numeric ? 'numeric' : 'default'}
      onChangeText={v => { setDraft(v); if (!numeric) onChange(v); }}
      onEndEditing={() => { if (numeric) { if (draft.trim() && Number.isFinite(Number(draft))) onChange(Number(draft)); else setDraft(String(value)); } }} />
  </View>;
}
function Palette({ label, value, onChange }) {
  return <View style={{ marginBottom: 14 }}><Text style={styles.label}>{label}</Text><View style={styles.row}>
    {colors.map(c => <Pressable key={c} accessibilityRole="button" accessibilityLabel={`${label} ${c}`} onPress={() => onChange(c)}
      style={{ backgroundColor: c, width: 27, height: 27, borderRadius: 14, borderWidth: value === c ? 3 : 1, borderColor: value === c ? '#9a8ef5' : '#d6dce6' }} />)}
  </View><TextInput accessibilityLabel={`${label} HEX`} style={[styles.input, { marginTop: 8 }]} defaultValue={value} key={value}
    onEndEditing={e => { if (/^#[0-9a-f]{6}$/i.test(e.nativeEvent.text)) onChange(e.nativeEvent.text); }} /></View>;
}
function WidgetView({ item, selected, editing, scale, scaleY = scale, textScale = scale, onSelect, onMove, onAction, onInspect }) {
  const current = useRef({ item, scale, onMove, onSelect, onInspect });
  current.current = { item, scale, onMove, onSelect, onInspect };
  const hold = useRef(null);
  if (!hold.current) hold.current = createHold(() => current.current.onInspect(current.current.item.id));
  useEffect(() => () => hold.current.stop(), []);
  const origin = useRef({ x: 0, y: 0 });
  const drag = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { const c = current.current; origin.current = { x: c.item.x, y: c.item.y }; c.onSelect(c.item.id); hold.current.start(); },
    onPanResponderMove: (_, g) => { if (g.numberActiveTouches > 1) { hold.current.stop(); return; } if (hold.current.move(g.dx, g.dy) || Math.hypot(g.dx, g.dy) <= 8) return; const c = current.current; c.onMove(c.item.id, {
      x: Math.round((origin.current.x + g.dx / c.scale) / 4) * 4,
      y: Math.round((origin.current.y + g.dy / c.scale) / 4) * 4 }); },
    onPanResponderRelease: () => hold.current.stop(),
    onPanResponderTerminate: () => hold.current.stop(),
    onPanResponderTerminationRequest: () => false,
  })).current;
  const resizeOrigin = useRef({ width: 0, height: 0 });
  const resize = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { hold.current.stop(); resizeOrigin.current = { width: current.current.item.width, height: current.current.item.height }; },
    onPanResponderMove: (_, g) => { const c = current.current; c.onMove(c.item.id, {
      width: Math.min(WIDTH - c.item.x, Math.round(resizeOrigin.current.width + g.dx / c.scale)),
      height: Math.min(HEIGHT - c.item.y, Math.round(resizeOrigin.current.height + g.dy / c.scale)) }); },
  })).current;
  const content = <View style={{ flex: 1, overflow: 'hidden', borderRadius: item.radius * textScale,
    backgroundColor: item.background, justifyContent: 'center', alignItems: item.type === 'text' ? 'flex-start' : 'center' }}>
    {item.type === 'image' ? item.uri ? <Image accessibilityLabel={item.text || '사용자 이미지'} source={{ uri: item.uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
      : <View style={{ alignItems: 'center', gap: 8 }}><Text style={{ fontSize: 32 * textScale, color: '#8c7fce' }}>▧</Text><Text style={{ color: '#8c7fce', fontSize: 13 * textScale }}>이미지를 선택하세요</Text></View>
      : item.type !== 'box' && <Text style={{ color: item.color, fontSize: item.fontSize * textScale, paddingHorizontal: 8 * scale,
        fontWeight: item.type === 'button' ? '700' : '500' }}>{item.text}</Text>}
  </View>;
  return <View {...(editing ? drag.panHandlers : {})}
    accessible={editing} accessibilityRole={editing ? 'button' : undefined}
    accessibilityLabel={editing ? (item.text || names[item.type]) + ', 길게 눌러 속성 편집' : undefined}
    accessibilityActions={editing ? [{ name: 'activate', label: '속성 편집' }] : undefined}
    onAccessibilityAction={() => editing && onInspect(item.id)} style={{ position: 'absolute', left: item.x * scale, top: item.y * scaleY,
    width: item.width * scale, height: item.height * scaleY, borderWidth: selected && editing ? 2 : 0, borderColor: '#6554e8' }}>
    {editing ? content : <Pressable accessibilityRole={item.action.type !== 'none' ? 'button' : undefined}
      onPress={() => onAction(item.action)} style={{ flex: 1 }}>{content}</Pressable>}
    {selected && editing && <View {...resize.panHandlers} accessibilityLabel="크기 조절 핸들" style={styles.handle} />}
  </View>;
}

export default function App() {
  return <SafeAreaProvider><Studio /></SafeAreaProvider>;
}

function Studio() {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [previewSize, setPreviewSize] = useState({ width, height });
  const previewScale = viewport(previewSize.width, previewSize.height);
  const wide = false;
  const [project, setProject] = useState(initialProject);
  const [route, setRoute] = useState('home');
  const [records, setRecords] = useState([]);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [template, setTemplate] = useState('basic');
  const [importText, setImportText] = useState('');
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiCandidate, setAiCandidate] = useState(null);
  const [aiScreen, setAiScreen] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMessage, setAiMessage] = useState('');
  const aiRequest = useRef(null);
  const aiSequence = useRef(0);
  const aiId=useRef(null);
  const [aiCreditInfo,setAiCreditInfo]=useState(null);
  useEffect(()=>{
    aiSequence.current++; aiRequest.current?.abort(); setAiBusy(false);setAiCandidate(null);setAiScreen(null);setAiMessage('');
    aiId.current=null;
    return ()=>aiRequest.current?.abort();
  },[newName,aiPrompt,template,creating]);
  async function generateAI() {
    if(aiBusy)return;
    if(!connection){setNotice('홈의 서버 설정에서 먼저 연결해주세요.');return;}
    const seq=++aiSequence.current, controller=new AbortController();aiRequest.current=controller;
    setAiBusy(true);setAiCandidate(null);setNotice('');setAiMessage('');
    try {
      if(!aiId.current)aiId.current=makeRequestId();
      const result=await connection.generate(newName,aiPrompt,controller.signal,aiId.current);
      const candidate=parseProject(JSON.stringify(result.project));
      if(seq===aiSequence.current&&!controller.signal.aborted){setAiCandidate(candidate);setAiScreen(candidate.screens[0].id);aiId.current=null;setAiCreditInfo(info=>info?{...info,balance:result.balance}:info);}
    } catch(e){if(seq===aiSequence.current&&!controller.signal.aborted){if(e.status&&e.status!==409)aiId.current=null;setNotice(e.message||'생성에 실패했습니다.');}}
    finally {if(seq===aiSequence.current)setAiBusy(false);}
  }
  function cancelAI(){aiSequence.current++;aiRequest.current?.abort();setAiBusy(false);aiId.current=null;}
  const aiCurrent=aiCandidate?.screens.find(s=>s.id===aiScreen)||aiCandidate?.screens[0];
  async function aiAct(action){
    if(action.type==='navigate')setAiScreen(action.value);
    if(action.type==='message')setAiMessage(action.value);
    if(action.type==='url'&&isSafeUrl(action.value))try{await Linking.openURL(action.value);}catch{setAiMessage('링크를 열 수 없습니다.');}
  }
  const [menu, setMenu] = useState(false);
  const [servicePanel,setServicePanel]=useState(null);
  const [aiUndo,setAiUndo]=useState(null);
  const [inspectOpen, setInspectOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [leave, setLeave] = useState(false);
  const revision = useRef(0);
  const busy = useRef(false);
  const [screenId, setScreenId] = useState(null);
  const [selectedId, select] = useState(null);
  const [tab, setTab] = useState('canvas');
  const [preview, setPreview] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState('불러오는 중');
  const [notice, setNotice] = useState('');
  const [serverSettings, setServerSettings] = useState(false);
  const [serverUrl, setServerUrl] = useState(process.env.EXPO_PUBLIC_SERVER_URL || 'http://localhost:8787');
  const [serverToken, setServerToken] = useState('');
  const [connection, setConnection] = useState(null);
  useEffect(()=>{let live=true;setAiCreditInfo(null);if(creating&&template==='ai'&&connection)connection.billing().then(info=>{if(live)setAiCreditInfo(info);}).catch(()=>{});return()=>{live=false;};},[creating,template,connection]);
  const [published, setPublished] = useState({});
  const [networkBusy, setNetworkBusy] = useState(false);
  const [connectionError, setConnectionError] = useState(false);
  const networkLock = useRef(false);
  const remote = id => published[id];
  function publishedList(apps) { setPublished(Object.fromEntries(apps.map(a=>[a.projectId,a]))); }
  async function serverAction(action) {
    if(networkLock.current) return;
    networkLock.current=true; setNetworkBusy(true);
    try { await action(); setConnectionError(false); }
    catch(e) { setConnectionError(true); setNotice(e.message || '서버에 연결할 수 없습니다.'); }
    finally { networkLock.current=false; setNetworkBusy(false); }
  }
  const [name,setName]=useState(''),[password,setPassword]=useState('');
  const [member,setMember]=useState(false),[confirmRemoval,setConfirmRemoval]=useState(false);
  function showPolicy(){try{Linking.openURL(connection?.privacyUrl||normalizeServer(serverUrl)+'/privacy').catch(()=>setNotice('방침 페이지를 열 수 없습니다.'));}catch{setNotice('서버 주소를 확인해주세요.');}}
  function authenticate(signup){serverAction(async()=>{
    const origin=normalizeServer(serverUrl),url=new URL(origin);
    if(url.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(url.hostname))throw new Error('HTTPS 서버 주소를 입력해주세요.');
    const r=await fetch(origin+(signup?'/auth/signup':'/auth/login'),{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,password})});
    const result=await r.json();if(!r.ok)throw new Error(result.error);
    const client=publishingClient(origin,result.token);
    publishedList((await client.list()).apps);setConnection(client);setMember(true);setConfirmRemoval(false);setPassword('');setServerToken('');setNotice(signup?'가입 완료 · 5,000토큰 지급':'로그인 완료');setServerSettings(false);
    await AsyncStorage.setItem('studio.server.url',origin);
  });}
  function connect() { serverAction(async()=>{
    const client=publishingClient(serverUrl,serverToken);
    const result=await client.list(); publishedList(result.apps);setMember(false);setConfirmRemoval(false); setConnection(client); setServerSettings(false);
    await AsyncStorage.setItem('studio.server.url',serverUrl.trim());
  }); }
  function refresh() { if(connection) serverAction(async()=>publishedList((await connection.list()).apps)); }
  function publishSaved(p) {
    if(!connection) { setServerSettings(true); return; }
    serverAction(async()=>{const result=await connection.publish(p); setPublished(all=>({...all,[p.id]:result}));});
  }
  function toggleRemote(p) {
    if(!connection || !remote(p.id)) return;
    serverAction(async()=>{const r=remote(p.id);const result=await connection.toggle(r.id,r.status!=='running');setPublished(all=>({...all,[p.id]:result}));});
  }
  const [transfer, setTransfer] = useState(null);
  const [json, setJson] = useState('');
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const hide = () => NavigationBar.setHidden(true);
    hide();
    const active = AppState.addEventListener('change', state => { if (state === 'active') hide(); });
    const keyboard = Keyboard.addListener('keyboardDidHide', hide);
    return () => { active.remove(); keyboard.remove(); NavigationBar.setHidden(false); };
  }, []);
  const screen = project.screens.find(s => s.id === screenId) || project.screens[0];
  const selected = screen.widgets.find(w => w.id === selectedId);
  const scale = Math.max(.2, Math.min(1, (width - 48) / WIDTH));
  useEffect(() => {
    let live = true;
    AsyncStorage.getItem('studio.server.url').then(value=>{if(live&&value)setServerUrl(value);}).catch(()=>{});
    repository.list().then(({ records, warnings }) => { if (live) { setRecords(records); if (warnings.length) setNotice(warnings.join('\n')); } })
      .catch(() => { if (live) setNotice('저장 앱을 읽지 못했습니다. 앱을 다시 실행해주세요. 기존 데이터는 유지됩니다.'); })
      .finally(() => { if (live) setLoaded(true); });
    return () => { live = false; };
  }, []);
  function keep(record) {
    setRecords(list => [record, ...list.filter(r => r.project.id !== record.project.id)]);
  }
  function openProject(p) {
    setAiUndo(null);
    setProject(JSON.parse(JSON.stringify(p))); setScreenId(p.screens[0].id); select(null);
    setPreview(false); setTab('canvas'); setInspectOpen(false); setMenu(false);
    setDirty(false); setStatus('기기에 저장됨'); revision.current++; setRoute('editor');
  }
  async function save(goHome = false) {
    if (busy.current) return;
    busy.current = true; setSaving(true);
    const version = revision.current;
    setStatus('저장 중…');
    try {
      const record = await repository.save(project); keep(record);
      if (version === revision.current) { setStatus('기기에 저장됨'); setDirty(false); }
      if (goHome && version === revision.current) { setLeave(false); setMenu(false); setRoute('home'); }
    } catch (e) { setStatus('저장 실패'); setNotice(e.message || '저장 공간을 확인해주세요.'); }
    finally { busy.current = false; setSaving(false); }
  }
  function edit(fn) { revision.current++; setDirty(true); setProject(p => typeof fn === 'function' ? fn(p) : fn); setStatus('저장하지 않은 변경'); }
  function home() { setMenu(false); if (dirty) setLeave(true); else setRoute('home'); }
  async function create() {
    if (busy.current) return;
    busy.current = true; setSaving(true);
    try {
      if (template === 'import' && !importText.trim()) throw new Error('백업 JSON을 붙여넣어주세요.');
      if(template==='ai'&&!aiCandidate)throw new Error('먼저 앱을 생성해주세요.');
      const p = template==='ai' ? parseProject(JSON.stringify(aiCandidate)) : createProject(newName, template, template === 'import' ? importText : undefined);
      const record = await repository.save(p); keep(record); setCreating(false); openProject(p);
    } catch (e) { setNotice(e.message || '앱을 생성하지 못했습니다.'); }
    finally { busy.current = false; setSaving(false); }
  }
  function patchScreen(patch) { edit(p => ({ ...p, screens: p.screens.map(s => s.id === screen.id ? { ...s, ...patch } : s) })); }
  function patchWidget(id, patch) { edit(p => updateWidget(p, screen.id, id, patch)); }
  function add(type) {
    const w = widget(type, Math.min(480, 24 + screen.widgets.length * 28));
    patchScreen({ widgets: [...screen.widgets, w] }); select(w.id); setTab('canvas');
  }
  async function pickImage() {
    const targetScreen = screen.id, targetWidget = selected.id;
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], base64: true, quality: .65,
        allowsEditing: true });
      if (result.canceled) return;
      const a = result.assets[0];
      if (!a.base64 || a.base64.length > 2000000) { setNotice('2 MB 이하 이미지를 사용해주세요. 큰 이미지는 먼저 크기를 줄여주세요.'); return; }
      const mime = a.mimeType || 'image/jpeg';
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) { setNotice('JPEG, PNG, WebP 이미지를 선택해주세요.'); return; }
      edit(p => updateWidget(p, targetScreen, targetWidget, { uri: `data:${mime};base64,${a.base64}` }));
    } catch { setNotice('이미지를 열 수 없습니다. 사진 접근 권한을 확인해주세요.'); }
  }
  async function act(action) {
    if (action.type === 'navigate') {
      if (project.screens.some(s => s.id === action.value)) setScreenId(action.value);
      else setNotice('이동할 화면을 지정해주세요.');
    } else if (action.type === 'message') setNotice(action.value || '메시지를 입력해주세요.');
    else if (action.type === 'url') {
      if (!isSafeUrl(action.value)) { setNotice('http:// 또는 https:// 주소를 입력해주세요.'); return; }
      try { await Linking.openURL(action.value); } catch { setNotice('링크를 열 수 없습니다. 주소를 확인해주세요.'); }
    }
  }
  const library = <ScrollView style={wide ? styles.side : styles.mobilePanel} contentContainerStyle={styles.panelContent}>
    <Text style={styles.eyebrow}>BUILD YOUR IDEA</Text><Text style={styles.heading}>위젯 라이브러리</Text>

    <View style={styles.grid}>{Object.entries(names).map(([type, name]) => <Pressable key={type} onPress={() => add(type)} style={styles.widgetCard}>
      <Text style={{ color: '#6554e8', fontSize: 26 }}>{({ text: 'T', button: '▣', image: '▧', box: '□' })[type]}</Text>
      <Text style={styles.buttonText}>{name} +</Text></Pressable>)}</View>
    <Text style={styles.section}>화면</Text>
    {project.screens.map((s, i) => <Button key={s.id} active={s.id === screen.id} onPress={() => { setScreenId(s.id); select(null); }}>{`${i + 1}. ${s.name}`}</Button>)}
    <Button onPress={() => { const s = { id: uid(), name: `화면 ${project.screens.length + 1}`, background: '#ffffff', widgets: [] };
      edit(p => ({ ...p, screens: [...p.screens, s] })); setScreenId(s.id); select(null); }}>+ 화면 추가</Button>
    <Text style={styles.section}>화면 설정</Text>
    <Field label="앱 제목" value={project.name} onChange={name => edit(p => ({ ...p, name }))} />
    <Field label="화면 이름" value={screen.name} onChange={name => patchScreen({ name })} />
    <Palette label="화면 배경" value={screen.background} onChange={background => patchScreen({ background })} />
    <Button danger disabled={project.screens.length === 1} onPress={() => { edit(p => removeScreen(p, screen.id)); setScreenId(null); select(null); }}>현재 화면 삭제</Button>
    <Text style={styles.section}>레이어</Text>
    {[...screen.widgets].reverse().map(w => <Button key={w.id} active={w.id === selectedId} onPress={() => { select(w.id); setTab('canvas'); }}>
      {names[w.type]} · {w.text.slice(0, 12) || '이름 없음'}</Button>)}

  </ScrollView>;
  const inspector = <ScrollView style={wide ? styles.side : styles.mobilePanel} contentContainerStyle={styles.panelContent} keyboardShouldPersistTaps="handled">
    <Text style={styles.eyebrow}>INSPECTOR</Text><Text style={styles.heading}>{selected ? `${names[selected.type]} 속성` : '화면 속성'}</Text>
    {selected ? <>
      <Button onPress={() => select(null)}>← 화면 설정</Button>
      {selected.type !== 'box' && <Field label={selected.type === 'image' ? '이미지 설명' : '표시할 텍스트'} value={selected.text} onChange={text => patchWidget(selected.id, { text })} />}
      <Text style={styles.section}>위치와 크기</Text>
      <View style={styles.grid}>{[['x','X'],['y','Y'],['width','너비'],['height','높이']].map(([k,label]) => <View key={k} style={{ width: '46%' }}>
        <Field label={label} numeric value={selected[k]} onChange={v => patchWidget(selected.id, { [k]: v })} /></View>)}</View>
      <Field label="모서리 둥글기" numeric value={selected.radius} onChange={radius => patchWidget(selected.id, { radius })} />
      {['text','button'].includes(selected.type) && <><Field label="글자 크기" numeric value={selected.fontSize} onChange={fontSize => patchWidget(selected.id, { fontSize })} />
        <Palette label="글자 색상" value={selected.color} onChange={color => patchWidget(selected.id, { color })} /></>}
      <Palette label="배경 색상" value={selected.background} onChange={background => patchWidget(selected.id, { background })} />
      {selected.type === 'image' && <><Button onPress={pickImage}>기기에서 이미지 선택</Button>
        <Button onPress={() => patchWidget(selected.id, { uri: '' })}>이미지 제거</Button></>}
      {['button','image'].includes(selected.type) && <><Text style={styles.section}>탭했을 때</Text>
        {Object.entries({ none: '동작 없음', navigate: '화면 이동', message: '메시지 표시', url: '웹 링크 열기' }).map(([type,label]) =>
          <Button key={type} active={selected.action.type === type} onPress={() => patchWidget(selected.id, { action: { type,
            value: type === 'navigate' ? project.screens[0].id : '' } })}>{label}</Button>)}
        {selected.action.type === 'navigate' ? project.screens.map(s => <Button key={s.id} active={selected.action.value === s.id}
          onPress={() => patchWidget(selected.id, { action: { type: 'navigate', value: s.id } })}>{`→ ${s.name}`}</Button>)
          : selected.action.type !== 'none' && <Field label={selected.action.type === 'url' ? 'http(s) 주소' : '메시지 내용'} value={selected.action.value}
            onChange={value => patchWidget(selected.id, { action: { ...selected.action, value } })} />}</>}
      <Text style={styles.section}>편집</Text><View style={styles.row}>
        <Button onPress={() => { const copy = fit({ ...selected, id: uid(), x: selected.x + 12, y: selected.y + 12 }); patchScreen({ widgets: [...screen.widgets, copy] }); select(copy.id); }}>복제</Button>
        <Button onPress={() => patchScreen({ widgets: [...screen.widgets.filter(w => w.id !== selected.id), selected] })}>맨 앞으로</Button>
        <Button onPress={() => patchScreen({ widgets: [selected, ...screen.widgets.filter(w => w.id !== selected.id)] })}>맨 뒤로</Button>
        <Button danger onPress={() => { patchScreen({ widgets: screen.widgets.filter(w => w.id !== selected.id) }); select(null); }}>삭제</Button>
      </View></> : <>
      <Field label="프로젝트 이름" value={project.name} onChange={name => edit(p => ({ ...p, name }))} />
      <Field label="화면 이름" value={screen.name} onChange={name => patchScreen({ name })} />
      <Palette label="화면 배경" value={screen.background} onChange={background => patchScreen({ background })} />

      <Button danger disabled={project.screens.length === 1} onPress={() => { edit(p => removeScreen(p, screen.id)); setScreenId(null); select(null); }}>현재 화면 삭제</Button>
    </>}
  </ScrollView>;
  if (!loaded) return <SafeAreaView style={styles.root}><Text style={{ padding: 40 }}>스튜디오를 준비하고 있습니다…</Text></SafeAreaView>;
  return <SafeAreaView style={styles.root}><NavigationBar hidden /><StatusBar barStyle="dark-content" hidden={preview && route === 'editor'} />
    {route === 'home' ? <ScrollView contentContainerStyle={styles.homeContent}>
      <Text style={styles.homeTitle}>내 앱</Text>
      <View style={styles.row}><Button onPress={()=>setServerSettings(true)}>{connection?'계정 설정':'로그인 / 회원가입'}</Button><Button disabled={!connection || networkBusy} onPress={refresh}>새로고침</Button>
      <Button onPress={()=>setServicePanel({type:'wallet'})}>AI 토큰</Button>
      <Text style={styles.muted}>{networkBusy?'처리 중…':connectionError?'연결 확인 필요':connection?'연결됨':'미연결'}</Text></View>

      <View style={{ marginVertical: 24 }}><Button active onPress={() => { setNewName(''); setTemplate('basic'); setImportText(''); setCreating(true); }}>+ 새 앱 만들기</Button></View>
      {!records.length && <View style={styles.empty}><Text style={styles.heading}>저장된 앱 없음</Text><Text style={styles.muted}></Text></View>}
      <View style={styles.appGrid}>{records.map(record => <View key={record.project.id} style={styles.appCard}>
        <View style={styles.appIcon}><Text style={{ fontSize: 26, color: '#6554e8' }}>{record.project.name.slice(0,1)}</Text></View>
        <Text style={styles.heading}>{record.project.name}</Text>
        <Text style={styles.muted}>{record.project.screens.length}개 화면 · 저장 {new Date(record.savedAt).toLocaleString()}</Text>
        <View style={styles.metrics}>
          <Text style={styles.muted}>{connectionError?'상태 확인 필요':remote(record.project.id)?.status==='running'?'구동 중':remote(record.project.id)?'중지됨':'미게시'}</Text>
          <Text style={styles.muted}>접속 {remote(record.project.id)?.stats.views ?? '—'}회 · 전송 {remote(record.project.id)?(remote(record.project.id).stats.bytes/1024).toFixed(1)+' KB':'—'}</Text>
          {remote(record.project.id) && <Text selectable style={styles.muted}>{remote(record.project.id).url}</Text>}
        </View>
        <Text style={styles.muted}>게시하면 문구와 이미지가 서버에 저장되고 주소나 QR을 가진 사람이 볼 수 있습니다.</Text>
        <View style={styles.row}><Button active onPress={() => openProject(record.project)}>편집하기</Button>
          <Button onPress={() => { setJson(JSON.stringify(record.project, null, 2)); setTransfer('export'); }}>백업</Button>
          <Button disabled={networkBusy} onPress={()=>publishSaved(record.project)}>{remote(record.project.id)?'저장본 재게시':'웹 게시'}</Button>
          {remote(record.project.id) && <><Button disabled={networkBusy || !connection} onPress={()=>toggleRemote(record.project)}>{remote(record.project.id).status==='running'?'중지':'구동'}</Button>
            <Button onPress={()=>setServicePanel({type:'qr',id:remote(record.project.id).id})}>QR</Button>
            <Button disabled={remote(record.project.id).status!=='running'} onPress={()=>Linking.openURL(remote(record.project.id).url).catch(()=>setNotice('주소를 열 수 없습니다.'))}>웹 열기</Button></>}</View>
      </View>)}</View>
    </ScrollView> : <View style={{ flex: 1 }}>
      <View style={[styles.workspace, { paddingTop: 38 }]}>
        <View pointerEvents="none" style={styles.breadcrumb}><Text numberOfLines={1} style={styles.breadcrumbText}>{project.name}</Text><Text numberOfLines={1} style={styles.breadcrumbText}>{project.screens.indexOf(screen) + 1}/{project.screens.length} · {screen.name}</Text></View>
        {!preview && tab === 'library' && library}
        {(preview || tab === 'canvas') && <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.canvasArea}>
          
          <View style={[styles.canvas, { width: WIDTH * scale, height: HEIGHT * scale, backgroundColor: screen.background }]}>
            <Pressable accessibilityLabel="빈 캔버스" onPress={() => select(null)} style={StyleSheet.absoluteFill} />
            {screen.widgets.map(w => <WidgetView key={screen.id + w.id} item={w} selected={w.id === selectedId} editing={!preview} scale={scale}
              onSelect={select} onMove={patchWidget} onAction={act} onInspect={id => { select(id); setInspectOpen(true); }} />)}
          </View>
          <Text accessibilityLiveRegion="polite" style={styles.muted}>{status}</Text>
          {preview && <Button onPress={() => setScreenId(project.screens[0].id)}>첫 화면으로</Button>}
        </ScrollView>}
      </View>
      {!preview && <View style={styles.bottomTabs}>{[['library','위젯 / 화면'],['canvas','캔버스']].map(([key,label]) =>
        <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: tab === key }} onPress={() => setTab(key)} style={[styles.bottomTab, tab === key && styles.tabSelected]}>
          <Text style={[styles.buttonText, tab === key && { color: '#6554e8' }]}>{label}</Text></Pressable>)}</View>}
      {menu && <Pressable accessibilityLabel="메뉴 닫기" onPress={() => setMenu(false)} style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(25,25,50,.12)', zIndex: 20 }]} />}
      <View pointerEvents="box-none" style={styles.radialArea}>
        {menu && <>
          <Pressable accessibilityRole="button" disabled={saving} accessibilityLabel="저장" style={[styles.orbit, { left: 10, top: 45 }]} onPress={() => { setMenu(false); save(); }}><Text style={styles.orbitIcon}>↓</Text><Text style={styles.buttonText}>저장</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={preview ? '편집으로' : '미리보기'} style={[styles.orbit, { left: 65, top: 124 }]} onPress={() => { setPreview(!preview); select(null); setTab('canvas'); setMenu(false); }}><Text style={styles.orbitIcon}>{preview ? '✎' : '▷'}</Text><Text style={styles.buttonText}>{preview ? '편집' : '미리보기'}</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="AI 편집" style={[styles.orbit,{right:65,top:124}]} onPress={()=>{setMenu(false);setServicePanel({type:'ai'});}}><Text style={styles.orbitIcon}>AI</Text><Text style={styles.buttonText}>명령</Text></Pressable>
          <Pressable accessibilityRole="button" disabled={saving} accessibilityLabel="홈으로 이동" style={[styles.orbit, { right: 10, top: 45 }]} onPress={home}><Text style={styles.orbitIcon}>⌂</Text><Text style={styles.buttonText}>홈으로</Text></Pressable>
        </>}
        <Pressable accessibilityRole="button" accessibilityLabel="편집 메뉴" accessibilityState={{ expanded: menu }} hitSlop={{ bottom: 12 }} onPress={() => setMenu(!menu)} style={styles.menuCircle}>
          <Text style={{ color: '#fff', fontSize: 23, marginTop: 24 }}>{menu ? '×' : '•••'}</Text>
        </Pressable>
      </View>
      {aiUndo&&<Button disabled={revision.current!==aiUndo.after} onPress={()=>{edit(aiUndo.project);setAiUndo(null);}}>AI 변경 되돌리기</Button>}
    </View>}
    {servicePanel&&<ServicePanel mode={servicePanel} client={connection} project={project} screenId={screen.id} widgetId={selectedId} revision={revision.current} onClose={()=>setServicePanel(null)}
      onApply={(candidate,version)=>{if(revision.current!==version){setNotice('편집 내용이 변경되어 적용하지 않았습니다.');return;}const before=project;edit(candidate);setAiUndo({project:before,after:revision.current});select(null);}}
      renderPreview={candidate=><View style={{alignSelf:'center',position:'relative',width:WIDTH*scale,height:HEIGHT*scale,backgroundColor:(candidate.screens.find(s=>s.id===screen.id)||candidate.screens[0]).background,overflow:'hidden'}}>
        {(candidate.screens.find(s=>s.id===screen.id)||candidate.screens[0]).widgets.map(item=><WidgetView key={item.id} item={item} editing={false} selected={false} scale={scale} onAction={()=>{}} />)}
      </View>}/>} 
    <Modal visible={preview && route === 'editor'} presentationStyle="fullScreen" statusBarTranslucent navigationBarTranslucent animationType="fade" onRequestClose={() => notice ? setNotice('') : setPreview(false)}>
      <View style={{ flex: 1, backgroundColor: screen.background, overflow: 'hidden' }} onLayout={e => {
        const { width, height } = e.nativeEvent.layout; setPreviewSize({ width, height });
      }}>
        <StatusBar hidden /><NavigationBar hidden />
        {screen.widgets.map(w => <WidgetView key={screen.id + w.id} item={w} selected={false} editing={false}
          scale={previewScale.x} scaleY={previewScale.y} textScale={previewScale.text} onAction={act} />)}
        <Pressable accessibilityRole="button" accessibilityLabel="미리보기 종료" onPress={() => setPreview(false)}
          hitSlop={10} style={[styles.previewExit, { top: Math.max(10, insets.top), right: Math.max(10, insets.right) }]}><Text style={{ color: '#fff', fontSize: 20 }}>×</Text></Pressable>
        {!!notice && <View style={styles.previewNotice}><View style={styles.dialog}><Text style={styles.heading}>알림</Text><Text style={{ marginVertical: 16 }}>{notice}</Text><Button onPress={() => setNotice('')}>확인</Button></View></View>}
      </View>
    </Modal>
    <Modal visible={serverSettings} animationType="slide" onRequestClose={()=>{if(!networkBusy)setServerSettings(false);}}>
      <SafeAreaView style={styles.root}><ScrollView contentContainerStyle={styles.homeContent} keyboardShouldPersistTaps="handled">
        <Text style={styles.heading}>서버 연결</Text><InlineNotice message={notice} dismiss={()=>setNotice('')} />
        <Field label="서버 주소" value={serverUrl} onChange={setServerUrl} />
        <Button onPress={showPolicy}>개인정보 처리방침</Button>
        {connection&&member&&<><Button danger disabled={networkBusy} onPress={()=>setConfirmRemoval(true)}>회원 탈퇴</Button>{confirmRemoval&&<><Text>계정과 게시 앱을 삭제합니다. AI 토큰 사용 권한을 잃습니다. 기기 초안은 앱 데이터 삭제로 지울 수 있습니다. 유료 결제 문의는 처리방침의 연락처를 이용하세요.</Text><Button onPress={()=>setConfirmRemoval(false)}>돌아가기</Button><Button danger disabled={networkBusy} onPress={()=>serverAction(async()=>{await connection.withdraw();setConnection(null);setMember(false);setConfirmRemoval(false);setPublished({});setServerToken('');setName('');setNotice('탈퇴가 완료되었습니다.');})}>계정 삭제 확정</Button></>}</>}
        {!connection&&<><TextInput style={styles.input} accessibilityLabel="아이디" placeholder="아이디 (영문·숫자·밑줄 4~32자)" autoCapitalize="none" autoCorrect={false} value={name} onChangeText={setName}/>
        <TextInput style={styles.input} accessibilityLabel="비밀번호" placeholder="비밀번호 (12~128자)" secureTextEntry value={password} onChangeText={setPassword}/>
        <Text>가입 시 아이디와 비밀번호로 계정과 토큰 지갑을 만듭니다. 자세한 처리 내용은 위 방침에서 확인할 수 있습니다.</Text>
        <View style={styles.row}><Button disabled={networkBusy} onPress={()=>authenticate(false)}>로그인</Button><Button disabled={networkBusy} onPress={()=>authenticate(true)}>회원가입</Button></View></>}
        <Text style={styles.label}>관리 토큰</Text><TextInput accessibilityLabel="관리 토큰" secureTextEntry autoCapitalize="none" autoCorrect={false} style={styles.input} value={serverToken} onChangeText={setServerToken} />
        <View style={[styles.row,{marginTop:20}]}><Button active disabled={networkBusy} onPress={connect}>연결</Button><Button disabled={networkBusy} onPress={()=>setServerSettings(false)}>닫기</Button>
        <Button disabled={!connection || networkBusy} onPress={()=>serverAction(async()=>{await connection.logout();setConnection(null);setPublished({});setServerToken('');setConnectionError(false);setServerSettings(false);})}>로그아웃</Button></View>
      </ScrollView></SafeAreaView>
    </Modal>
    <Modal visible={inspectOpen && route === 'editor'} animationType="slide" onRequestClose={() => setInspectOpen(false)}>
      <SafeAreaView style={styles.root}><View style={styles.sheetHeading}><Text style={styles.heading}>위젯 속성</Text><Button onPress={() => setInspectOpen(false)}>완료 · 캔버스로</Button></View><InlineNotice message={notice} dismiss={() => setNotice('')} />{inspector}</SafeAreaView>
    </Modal>
    <Modal visible={creating} animationType="slide" onRequestClose={() => { if (!saving) setCreating(false); }}>
      <SafeAreaView style={styles.root}><ScrollView contentContainerStyle={styles.homeContent} keyboardShouldPersistTaps="handled">
        <Text style={styles.homeTitle}>새 앱</Text>
        <InlineNotice message={notice} dismiss={() => setNotice('')} />
        <Field label="앱 제목 (최대 60자)" value={newName} onChange={setNewName} />
        <Text style={styles.section}>시작 템플릿</Text>
        {TEMPLATES.map(t => <Pressable accessibilityRole="radio" accessibilityState={{ checked: template === t.id }} key={t.id} onPress={() => setTemplate(t.id)} style={[styles.templateCard, template === t.id && styles.templateSelected]}>
          <Text style={styles.heading}>{t.name}</Text>
          <View style={styles.templatePreview}><View style={{ width: '60%', height: 8, backgroundColor: '#cdc7f7', borderRadius: 4 }} />{t.id !== 'blank' && <><View style={{ width: '100%', height: 35, backgroundColor: '#e9e6ff', marginVertical: 8, borderRadius: 5 }} /><View style={{ width: '70%', height: 12, backgroundColor: '#6554e8', borderRadius: 4 }} /></>}</View>
        </Pressable>)}
        <Button active={template==='ai'} onPress={()=>setTemplate('ai')}>AI로 만들기</Button>
        {template==='ai' && <><TransferNotice client={connection}/>
          {aiCreditInfo&&<Text style={styles.muted}>잔액 {(aiCreditInfo.balance*1000).toLocaleString()} 토큰 · 생성 완료 시 {(aiCreditInfo.cost*1000).toLocaleString()} 토큰</Text>}
          <TextInput accessibilityLabel="만들 앱 요청" placeholder="어떤 앱을 만들까요?" multiline maxLength={3000} value={aiPrompt} onChangeText={setAiPrompt}
            style={[styles.input,{minHeight:120,textAlignVertical:'top',marginVertical:12}]} />
          <View style={styles.row}><Button active disabled={aiBusy||!newName.trim()||!aiPrompt.trim()} onPress={generateAI}>{aiCandidate?'다시 생성':'생성'}</Button>
            {aiBusy&&<><Text style={styles.muted}>생성 중…</Text><Button onPress={cancelAI}>생성 취소</Button></>}</View>
          {aiCurrent&&<><View style={styles.row}>{aiCandidate.screens.map(screen=><Button key={screen.id} active={screen.id===aiCurrent.id} onPress={()=>setAiScreen(screen.id)}>{screen.name}</Button>)}</View>
            <View style={{alignSelf:'center',position:'relative',width:WIDTH*scale,height:HEIGHT*scale,backgroundColor:aiCurrent.background,overflow:'hidden',marginVertical:16}}>
              {aiCurrent.widgets.map(item=><WidgetView key={item.id} item={item} editing={false} selected={false} scale={scale} onAction={aiAct} />)}
            </View><InlineNotice message={aiMessage} dismiss={()=>setAiMessage('')} /></>}
        </>}
        <Button active={template === 'import'} onPress={() => setTemplate('import')}>기존 백업 가져오기</Button>
        {template === 'import' && <><TextInput accessibilityLabel="가져올 JSON" multiline value={importText} onChangeText={setImportText} style={[styles.input, { minHeight: 160, textAlignVertical: 'top', marginVertical: 12 }]} /></>}
        <View style={styles.row}><Button disabled={saving} onPress={() => setCreating(false)}>취소</Button><Button active disabled={saving || aiBusy || !newName.trim() || (template==='ai'&&!aiCandidate)} onPress={create}>{saving ? '저장 중…' : template==='ai' ? '새 앱으로 저장' : '앱 만들기'}</Button></View>
      </ScrollView></SafeAreaView>
    </Modal>
    <Modal visible={leave} transparent animationType="fade" onRequestClose={() => { if (!saving) setLeave(false); }}><View style={styles.overlay}><View style={styles.dialog}>
      <Text style={styles.heading}>변경 내용을 저장할까요?</Text>
      <InlineNotice message={notice} dismiss={() => setNotice('')} />
      <Button active disabled={saving} onPress={() => save(true)}>저장하고 홈으로</Button><Button disabled={saving} onPress={() => { setLeave(false); setRoute('home'); }}>저장하지 않고 홈으로</Button><Button disabled={saving} onPress={() => setLeave(false)}>계속 편집</Button>
    </View></View></Modal>
    <Modal visible={!!notice && !creating && !inspectOpen && !leave && !preview && !serverSettings && !servicePanel} transparent animationType="fade" onRequestClose={() => setNotice('')}><View style={styles.overlay}><View style={styles.dialog}>
      <Text style={styles.heading}>알림</Text><Text style={{ lineHeight: 24, marginVertical: 16 }}>{notice}</Text><Button active onPress={() => setNotice('')}>확인</Button>
    </View></View></Modal>
    <Modal visible={!!transfer} transparent animationType="fade" onRequestClose={() => setTransfer(null)}><View style={styles.overlay}><View style={[styles.dialog, { maxWidth: 680 }]}>
      <Text style={styles.heading}>저장된 앱 백업</Text>

      <TextInput accessibilityLabel="프로젝트 JSON 백업" multiline style={[styles.input, { height: 260, textAlignVertical: 'top', marginVertical: 16 }]}
        value={json} onChangeText={() => {}} selectTextOnFocus />
      <Button onPress={() => setTransfer(null)}>닫기</Button>
    </View></View></Modal>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#f5f6fa' },
  breadcrumb: { position: 'absolute', top: 10, left: 14, right: 14, flexDirection: 'row', justifyContent: 'space-between', gap: 90 },
  breadcrumbText: { fontSize: 11, color: '#788095', flexShrink: 1, maxWidth: '38%' },
  previewExit: { position: 'absolute', width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(20,25,45,.35)', alignItems: 'center', justifyContent: 'center' },
  previewNotice: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: 'rgba(20,25,45,.35)' },
  homeContent: { padding: 24, paddingBottom: 60, width: '100%', maxWidth: 1000, alignSelf: 'center' },
  homeTitle: { fontSize: 32, fontWeight: '800', color: '#17243b', marginBottom: 16 },
  appGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 18 },
  appCard: { width: '100%', maxWidth: 450, padding: 22, borderRadius: 22, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e5e7ef' },
  appIcon: { width: 56, height: 56, borderRadius: 18, backgroundColor: '#eeeaff', alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  metrics: { padding: 14, marginVertical: 16, backgroundColor: '#f6f7fb', borderRadius: 12, gap: 6 },
  empty: { backgroundColor: '#fff', borderRadius: 20, padding: 28 },
  bottomTabs: { flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 1, borderColor: '#e5e7ef', padding: 10, gap: 12, paddingBottom: 16 },
  bottomTab: { flex: 1, alignItems: 'center', paddingVertical: 16, borderRadius: 14 },
  tabSelected: { backgroundColor: '#ece8ff' },
  radialArea: { position: 'absolute', top: 0, left: '50%', marginLeft: -150, width: 300, height: 214, zIndex: 30, overflow: 'hidden' },
  menuCircle: { position: 'absolute', top: -32, left: 118, width: 64, height: 64, borderRadius: 32, backgroundColor: '#6554e8', justifyContent: 'center', alignItems: 'center' },
  orbit: { position: 'absolute', width: 72, height: 72, borderRadius: 36, backgroundColor: '#fff', elevation: 8, shadowColor: '#29204d', shadowOpacity: .15, shadowRadius: 10, justifyContent: 'center', alignItems: 'center', gap: 4 },
  orbitIcon: { color: '#6554e8', fontSize: 23 },
  sheetHeading: { padding: 18, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center' },
  templateCard: { padding: 18, marginBottom: 12, borderRadius: 16, backgroundColor: '#fff', borderWidth: 2, borderColor: '#e5e7ef' },
  templateSelected: { borderColor: '#6554e8', backgroundColor: '#faf9ff' },
  templatePreview: { marginTop: 12, padding: 12, width: 130, minHeight: 80, backgroundColor: '#f4f3fa', borderRadius: 10 },
  header: { backgroundColor: '#fff', padding: 18, paddingTop: 32, borderBottomWidth: 1, borderColor: '#e5e7ef', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 },
  logo: { fontSize: 19, fontWeight: '800', color: '#4335a0', letterSpacing: 1 },
  workspace: { flex: 1, flexDirection: 'row' },
  side: { width: 280, flexGrow: 0, backgroundColor: '#fff', borderColor: '#e5e7ef', borderWidth: 1 },
  mobilePanel: { flex: 1, backgroundColor: '#fff' }, panelContent: { padding: 20, paddingBottom: 60 },
  eyebrow: { fontSize: 10, fontWeight: '800', color: '#958bbd', letterSpacing: 2, marginBottom: 8 },
  heading: { fontSize: 22, fontWeight: '700', color: '#17243b', marginBottom: 12 },
  muted: { fontSize: 12, color: '#7c859a', lineHeight: 20 },
  section: { fontSize: 13, fontWeight: '700', color: '#17243b', marginTop: 24, marginBottom: 12 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 12 },
  widgetCard: { width: '46%', minHeight: 86, padding: 14, backgroundColor: '#f7f6ff', borderRadius: 12, gap: 10 },
  button: { paddingHorizontal: 12, paddingVertical: 11, backgroundColor: '#f0eef9', borderRadius: 9, marginBottom: 5 },
  buttonText: { color: '#4e4780', fontWeight: '600', fontSize: 12 }, active: { backgroundColor: '#6554e8' },
  label: { color: '#788095', fontSize: 12, marginBottom: 7 },
  input: { borderWidth: 1, borderColor: '#dfe3ed', backgroundColor: '#fafbfe', borderRadius: 8, padding: 10, color: '#17243b', fontSize: 14 },
  canvasArea: { alignItems: 'center', paddingVertical: 26, paddingHorizontal: 16 },
  canvas: { borderRadius: 4, overflow: 'hidden', elevation: 4, shadowColor: '#25325b', shadowOpacity: .12, shadowRadius: 20 },
  handle: { position: 'absolute', right: -5, bottom: -5, width: 24, height: 24, backgroundColor: '#6554e8', borderRadius: 6, borderWidth: 3, borderColor: '#fff', zIndex: 10 },
  overlay: { flex: 1, backgroundColor: 'rgba(20,25,45,.45)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  dialog: { backgroundColor: '#fff', padding: 24, borderRadius: 20, width: '100%', maxWidth: 420 },
});
