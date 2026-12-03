import React,{useEffect,useState} from 'react';
import {View,Text,Switch} from 'react-native';
export default function TransferNotice({client}){
  const [notice,setNotice]=useState(null),[accepted,setAccepted]=useState(false);
  useEffect(()=>{
    let live=true;
    setAccepted(false);setNotice(null);
    client?.acceptAI('');
    client?.aiNotice().then(n=>{if(live)setNotice(n);}).catch(()=>{if(live)setNotice({ready:false});});
    return ()=>{live=false;client?.acceptAI('');};
  },[client]);
  return <View><Text>AI 기능 및 개인정보 국외 이전 (선택)</Text>
    <Text>{notice?.ai}</Text>
    <Text>{notice?.ready?'위 내용에 동의합니다.':'전송 조건을 확인할 수 있을 때 AI를 사용할 수 있습니다.'}</Text>
    <Switch accessibilityLabel="AI 국외 이전 동의" disabled={!notice?.ready} value={accepted} onValueChange={v=>{client.acceptAI(v?notice.version:'');setAccepted(v);}}/>
  </View>;
}
