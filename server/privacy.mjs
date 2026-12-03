import {createHash} from 'node:crypto';
export function privacy(env=process.env){
 const field=k=>env['PRIVACY_'+k]?.trim()||'운영자 확인 전';
 const transfer='AI 생성 시 앱 이름과 요청 문장, 편집 시 요청 문장과 화면·위젯 문구, 동작, 링크, 배치 정보를 전송합니다. 선택한 사진의 이미지 원본은 OpenAI 편집 요청에서 제외합니다. 전송은 사용자가 AI 작업을 실행할 때 HTTPS API로 이루어집니다. 동의를 거부하면 AI 생성·편집은 이용할 수 있지만 직접 편집은 가능합니다.';
 const ai=[transfer,'받는 자 및 연락처: '+field('AI_RECIPIENT'),'이전 국가: '+field('AI_COUNTRIES'),'목적: 요청한 앱 생성 및 편집','보유·이용 기간: '+field('AI_RETENTION')].join('\n');
 const version=createHash('sha256').update(ai).digest('hex');
 const ready=['AI_RECIPIENT','AI_COUNTRIES','AI_RETENTION'].every(k=>env['PRIVACY_'+k]?.trim());
 const text=[
 '개인정보 처리방침','시행일: '+field('DATE'),'운영자 및 개인정보 보호 담당자: '+field('OPERATOR'),'열람·정정·삭제·처리정지 및 문의: '+field('CONTACT'),
 '회원 관리 및 인증','가입 시 아이디와 비밀번호를 입력받고 서버에는 아이디, 내부 식별값, 솔트와 비밀번호 검증값을 저장합니다. 로그인 세션은 12시간 유효하며 로그아웃 시 해당 세션을 폐기합니다.',
 '프로젝트 저장 및 공개','직접 편집한 초안은 기기에 저장됩니다. 게시를 선택하면 화면 문구와 포함된 이미지 등이 서버에 저장되며 주소나 QR을 가진 사람이 볼 수 있습니다. 서버는 게시본과 방문 횟수·전송량을 관리합니다.',
 'AI 및 토큰','계정별 지급·잔액·선택 모델·이용 결과와 사용 내역을 관리합니다. AI 편집을 실행하면 편집할 프로젝트가 스튜디오 서버에 전달됩니다. AI 국외 이전 동의는 아래의 전송 조건을 확인한 뒤 선택할 수 있습니다.',ai,
 '처리위탁 및 보관','호스팅 사업자·리전 및 위탁 업무: '+field('HOSTING'),'결제 처리 및 거래 기록 보유 기준: '+field('PAYMENT'),'접속 로그 및 백업 보유·삭제 기간: '+field('BACKUPS'),
 '회원 탈퇴 및 파기','계정 설정의 회원 탈퇴를 이용할 수 있습니다. 탈퇴하면 로그인 세션을 무효화하고 계정 인증정보, 게시본, 지갑의 무료 잔액·AI 이용 결과를 삭제합니다. 유료 거래 기록과 백업은 위 보유 기준에 따라 운영자가 정리합니다. 기기에 저장한 초안은 기기에서 별도로 삭제할 수 있습니다.',
 '보호조치 및 권리 행사','비밀번호는 솔트와 scrypt로 검증하고 게시물과 지갑은 소유 계정별로 접근을 제한합니다. 본인 또는 대리인은 위 연락처로 권리 행사를 요청할 수 있습니다. 운영자는 본인 또는 대리 권한을 확인한 뒤 처리 결과를 안내합니다. 방침 변경 시 이 페이지에 시행일과 함께 공개합니다.'
 ].join('\n\n');
 return {text,ai,version,ready};
}
