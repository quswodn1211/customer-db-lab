import React,{useState,useEffect,useRef} from 'react';
import {Modal,View,Text,TextInput,Pressable,ScrollView,StyleSheet,Linking,Share,Platform} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import TransferNotice from './TransferNotice';
import {parseProject} from './model.mjs';
import {makeRequestId} from './publishing.mjs';

const tokens=n=>(n*1000).toLocaleString();
const Button=({children,onPress,disabled})=><Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[s.button,disabled&&{opacity:.4}]}><Text style={{color:'#fff'}}>{children}</Text></Pressable>;
export default function ServicePanel({mode,onClose,client,project,screenId,widgetId,revision,onApply,renderPreview}){
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[wallet,setWallet]=useState(null),[qr,setQr]=useState(null);
  const [prompt,setPrompt]=useState(''),[candidate,setCandidate]=useState(null),[confirmRefund,setConfirmRefund]=useState(null);
  const controller=useRef(null),lock=useRef(false),alive=useRef(true),request=useRef(null);
  const snapshot=useRef({project,revision,screenId,widgetId});
  useEffect(()=>()=>{alive.current=false;controller.current?.abort();},[]);
  async function run(fn){if(lock.current)return;lock.current=true;setBusy(true);setError('');try{await fn();}catch(e){if(alive.current)setError(e.message||'요청에 실패했습니다.');}finally{lock.current=false;if(alive.current)setBusy(false);}}
  const refresh=async()=>{const value=await client.billing();if(alive.current)setWallet(value);};
  useEffect(()=>{if(!client){setError('홈에서 서버에 연결해주세요.');return;}run(async()=>{if(mode.type==='qr'){const value=await client.qr(mode.id);if(alive.current)setQr(value);}else await refresh();});},[]);
  async function generate(){await run(async()=>{
    const source=snapshot.current;if(!request.current)request.current=makeRequestId();
    controller.current=new AbortController();
    let r;
    try{r=await client.edit(source.project,prompt,source.screenId,source.widgetId,controller.current.signal,request.current);}
    catch(e){if(e.status&&e.status!==409)request.current=null;throw e;}
    if(alive.current){setCandidate(parseProject(JSON.stringify(r.project)));await refresh();}
  });}
  return <Modal visible animationType="slide" onRequestClose={onClose}><SafeAreaView style={s.root}><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
    <View style={s.row}><Text style={s.title}>{mode.type==='qr'?'앱 QR':mode.type==='ai'?'AI 편집':'AI 토큰'}</Text><Button onPress={onClose}>닫기</Button></View>
    {!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    {mode.type==='qr'&&qr&&<>
      <View accessibilityLabel="앱 접속 QR 코드" style={{alignSelf:'center',backgroundColor:'#fff',padding:24,marginVertical:24}}>
        {qr.matrix.map((row,y)=><View key={y} style={{flexDirection:'row'}}>{row.map((black,x)=><View key={x} style={{width:5,height:5,backgroundColor:black?'#000':'#fff'}} />)}</View>)}
      </View><Text selectable style={s.url}>{qr.url}</Text><Button onPress={()=>Share.share({message:qr.url}).catch(e=>setError(e.message))}>주소 공유</Button></>}
    {wallet&&<><Text style={s.balance}>{tokens(wallet.balance)} 토큰</Text><Text style={s.muted}>AI 요청 완료 시 {tokens(wallet.cost)} 토큰{wallet.mode==='test'?' · 테스트':''}</Text></>}
    {mode.type==='ai'&&<><TransferNotice client={client}/>
      <TextInput accessibilityLabel="AI 편집 명령" placeholder="버튼을 보라색으로 바꿔줘" value={prompt} editable={!busy} maxLength={3000} onChangeText={v=>{setPrompt(v);setCandidate(null);request.current=null;}} onSubmitEditing={()=>{if(client&&prompt.trim()&&!busy)generate();}} style={s.input}/>
      <Button disabled={busy||!client||!prompt.trim()||!!candidate} onPress={generate}>{busy?'수정 중…':'변경안 생성'}</Button>
      {candidate&&<>{renderPreview(candidate)}<Button disabled={revision!==snapshot.current.revision} onPress={()=>{onApply(candidate,snapshot.current.revision);onClose();}}>적용</Button></>}
    </>}
    {mode.type==='wallet'&&wallet&&<>
      <Text style={s.heading}>AI 모델</Text><View style={s.row}>{wallet.models.map(model=><Button key={model} disabled={busy||wallet.model===model} onPress={()=>run(async()=>{await client.selectModel(model);await refresh();})}>{wallet.model===model?'✓ ':''}{model}</Button>)}</View>
      <View style={s.row}>{wallet.packs.map(pack=><Button key={pack.id} disabled={busy||!wallet.enabled||(Platform.OS!=='web'&&wallet.mode==='live')} onPress={()=>run(async()=>{const o=await client.order(pack.id);await Linking.openURL(o.url);})}>{tokens(pack.credits)} 토큰 · {pack.amount.toLocaleString()}원</Button>)}</View>
      {Platform.OS!=='web'&&wallet.mode==='live'&&<Text style={s.muted}>앱 결제 준비 중</Text>}
      {!wallet.enabled&&<Text style={s.muted}>결제 준비 중</Text>}
      <Button disabled={busy} onPress={()=>run(refresh)}>잔액 새로고침</Button>
      <Text style={s.heading}>충전 내역</Text>
      {wallet.orders.map(o=><View key={o.id} style={s.card}><Text>{o.amount.toLocaleString()}원 · {tokens(o.credits)} 토큰 · {{paid:'결제 완료',pending:'확인 대기',canceled:'취소됨'}[o.status]||o.status}</Text><Text style={s.muted}>{new Date(o.createdAt).toLocaleString()}</Text>
        <View style={s.row}><Button disabled={busy} onPress={()=>run(async()=>{await client.reconcile(o.id);await refresh();})}>결제 확인</Button>
          {o.status==='paid'&&o.remaining===o.credits&&<Button disabled={busy} onPress={()=>setConfirmRefund(o.id)}>환불</Button>}</View>
        {confirmRefund===o.id&&<View style={s.row}><Text>미사용 충전을 취소할까요?</Text><Button disabled={busy} onPress={()=>run(async()=>{await client.refund(o.id);setConfirmRefund(null);await refresh();})}>환불 확정</Button><Button onPress={()=>setConfirmRefund(null)}>돌아가기</Button></View>}
      </View>)}
      <Text style={s.heading}>사용 내역</Text>{wallet.usage.map(j=><Text key={j.id} style={s.muted}>{new Date(j.createdAt).toLocaleString()} · {{done:'완료',pending:'처리 중',failed:'실패'}[j.status]} · {tokens(j.cost)} 토큰</Text>)}
    </>}
  </ScrollView></SafeAreaView></Modal>;
}
const s=StyleSheet.create({root:{flex:1,backgroundColor:'#f5f6fa'},content:{padding:24,gap:16},row:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:10},title:{fontSize:24,fontWeight:'700',flex:1},heading:{fontSize:18,fontWeight:'600',marginTop:14},button:{backgroundColor:'#6554e8',padding:14,borderRadius:14,alignItems:'center'},input:{backgroundColor:'#fff',borderColor:'#dedbe9',borderWidth:1,borderRadius:14,padding:16},balance:{fontSize:30,fontWeight:'700'},muted:{fontSize:13,color:'#697386',lineHeight:22},error:{color:'#b42318',lineHeight:22},url:{textAlign:'center'},card:{backgroundColor:'#fff',padding:16,borderRadius:16,gap:10}});
