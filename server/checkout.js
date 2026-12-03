/* Hosted credit checkout only; never included in generated apps. */
(async()=>{
  const status=document.getElementById('status'),pay=document.getElementById('pay'),retry=document.getElementById('retry');
  const fragment=new URLSearchParams(location.hash.slice(1));
  let session;
  if(fragment.has('session')){session={id:fragment.get('id'),session:fragment.get('session')};sessionStorage.setItem('studio-checkout',JSON.stringify(session));history.replaceState(null,'',location.pathname);}
  else {try{session=JSON.parse(sessionStorage.getItem('studio-checkout'));}catch{}}
  async function post(path,data){const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const result=await r.json();if(!r.ok)throw new Error(result.error);return result;}
  const params=new URLSearchParams(location.search);
  try{
    if(!session)throw new Error('앱에서 충전을 다시 시작해주세요.');
    if(params.has('paymentKey')){
      const confirm=async()=>{retry.hidden=true;status.textContent='결제를 확인하는 중…';try{
        if(params.get('orderId')!==session.id)throw new Error('주문이 일치하지 않습니다.');
        const r=await post('/checkout/confirm',{...session,paymentKey:params.get('paymentKey'),amount:Number(params.get('amount'))});
        status.textContent=r.status==='paid'?'충전 완료. 앱으로 돌아가 잔액을 새로고침해주세요.':'취소된 결제입니다.';
        history.replaceState(null,'',location.pathname);sessionStorage.removeItem('studio-checkout');
      }catch(e){status.textContent=e.message;retry.hidden=false;}};
      retry.onclick=confirm;await confirm();return;
    }
    if(params.has('code'))throw new Error('결제가 취소되었거나 실패했습니다. 앱에서 다시 시도해주세요.');
    const order=await post('/checkout/session',session);
    status.textContent=(order.mode==='test'?'[테스트 결제] ':'')+(order.credits*1000).toLocaleString()+' 토큰 · '+order.amount.toLocaleString()+'원';
    const widgets=TossPayments(order.clientKey).widgets({customerKey:TossPayments.ANONYMOUS});
    await widgets.setAmount({currency:'KRW',value:order.amount});
    await widgets.renderPaymentMethods({selector:'#methods',variantKey:'DEFAULT'});
    await widgets.renderAgreement({selector:'#agreement',variantKey:'AGREEMENT'});
    pay.hidden=false;
    pay.onclick=async()=>{pay.disabled=true;try{
      await widgets.requestPayment({orderId:order.id,orderName:'AI '+(order.credits*1000).toLocaleString()+' 토큰',successUrl:location.origin+'/checkout',failUrl:location.origin+'/checkout'});
    }catch(e){status.textContent=e.message;pay.disabled=false;}};
  }catch(e){status.textContent=e.message;}
})();
