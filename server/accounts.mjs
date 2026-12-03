import { DatabaseSync } from 'node:sqlite';
import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const derive=promisify(scrypt);
const digest=value=>createHash('sha256').update(value).digest('hex');
const fail=(status,message)=>Object.assign(new Error(message),{status});
export function openAccounts(file){
  const db=new DatabaseSync(file);
  db.exec('CREATE TABLE IF NOT EXISTS users (name TEXT PRIMARY KEY, owner TEXT UNIQUE NOT NULL, salt BLOB NOT NULL, verifier BLOB NOT NULL); CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, owner TEXT NOT NULL, expires INTEGER NOT NULL)');
  db.exec('PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS withdrawals(owner TEXT PRIMARY KEY)');
  const lookup=db.prepare('SELECT * FROM users WHERE name=?');
  const dummy=randomBytes(16);
  let active=0, attempts=0, windowEnd=0;
  return {
    beginRemoval(owner){
      db.exec('BEGIN');
      try{
        db.prepare('INSERT OR IGNORE INTO withdrawals VALUES(?)').run(owner);
        db.prepare('DELETE FROM sessions WHERE owner=?').run(owner);
        db.prepare('DELETE FROM users WHERE owner=?').run(owner);
        db.exec('COMMIT');
      }catch(e){db.exec('ROLLBACK');throw e;}
    },
    pending:()=>db.prepare('SELECT owner FROM withdrawals').all(),
    finish:owner=>db.prepare('DELETE FROM withdrawals WHERE owner=?').run(owner),
    close:()=>db.close(),
    owner:token=>db.prepare('SELECT owner FROM sessions WHERE id=? AND expires>?').get(digest(token),Date.now())?.owner,
    logout:token=>db.prepare('DELETE FROM sessions WHERE id=?').run(digest(token)),
    async authenticate(signup,input,initialize){
      const name=typeof input?.name==='string'?input.name.trim().toLowerCase():'';
      const password=input?.password;
      if(!/^[a-z0-9_]{4,32}$/.test(name)||typeof password!=='string'||password.length<12||password.length>128)
        throw fail(400,'아이디는 영문·숫자·밑줄 4~32자, 비밀번호는 12~128자로 입력해주세요.');
      if(Date.now()>=windowEnd){windowEnd=Date.now()+60000;attempts=0;}
      if(active>=2||++attempts>60)throw fail(429,'잠시 후 다시 시도해주세요.');
      active++;
      try{
        const user=lookup.get(name);
        const salt=signup?randomBytes(16):user?.salt||dummy;
        const verifier=await derive(password,salt,32,{N:32768,r:8,p:3,maxmem:64*1024*1024});
        let owner=user?.owner;
        if(signup){
          owner=randomUUID();
          const row=db.prepare('INSERT OR IGNORE INTO users VALUES(?,?,?,?)').run(name,owner,salt,verifier);
          if(!row.changes)throw fail(409,'사용할 수 없는 아이디입니다.');
        }else if(!user||!timingSafeEqual(user.verifier,verifier))throw fail(401,'아이디 또는 비밀번호를 확인해주세요.');
        await initialize(owner);
        if(lookup.get(name)?.owner!==owner)throw fail(401,'탈퇴한 계정입니다.');
        const token=randomBytes(32).toString('hex');
        db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
        db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),owner,Date.now()+12*3600000);
        return {token};
      }finally{active--;}
    }
  };
}
