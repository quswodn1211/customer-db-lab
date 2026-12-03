import { writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
const config = {host:'127.0.0.1',port:8787,publicBase:'http://localhost:8787',
  allowedOrigins:['http://localhost:8081','http://localhost:8091','http://localhost:8082'],tokens:[randomBytes(32).toString('hex')]};
try {
  await writeFile(new URL('./config.local.json',import.meta.url),JSON.stringify(config,null,2),{flag:'wx',mode:0o600});
  console.log('server/config.local.json 생성 완료. 관리 토큰은 해당 파일에서 확인하세요.');
} catch(e) { if(e.code==='EEXIST') console.log('기존 설정을 유지합니다.'); else throw e; }
