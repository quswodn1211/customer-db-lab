import {toQR} from './vendor/toqr.mjs';
// Vendored toqr 0.1.1 (MIT). URLs never go to a third-party QR API.
export function qrMatrix(text){
  if(typeof text!=='string'||Buffer.byteLength(text)>512)throw Object.assign(new Error('QR 주소가 너무 깁니다.'),{status:400});
  const flat=toQR(text,1),size=Math.sqrt(flat.length);
  return Array.from({length:size},(_,y)=>Array.from(flat.slice(y*size,(y+1)*size),Boolean));
}
export function qrSvg(text){const m=qrMatrix(text),size=m.length+8;let path='';m.forEach((r,y)=>r.forEach((v,x)=>{if(v)path+=`M${x+4},${y+4}h1v1h-1z`;}));return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path fill="white" d="M0 0h${size}v${size}H0z"/><path fill="black" d="${path}"/></svg>`;}
