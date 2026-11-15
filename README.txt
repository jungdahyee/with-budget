같이가계부 V4 Shared — 실제 사용용 공유 버전
=========================================

이 버전의 핵심ㅔ
- 여러 가계부 관리
- 여러 명이 같은 가계부 실시간 공유
- 초대코드 / 초대링크 참여
- 각 기기에서 누가 기록했는지 구분
- 지출 / 환전·현금인출 / 현금지갑 로직
- 날짜별 내역 + 검색 + 필터
- 통화별 정산
- 사람별 결제금액 / 총 사용금액 / 최종 송금
- 브라우저에 오프라인 사본 저장
- 앱을 새 버전으로 교체해도 가계부 데이터는 DB에 유지

[처음 한 번만 필요한 설정]

1. Supabase에서 새 프로젝트를 만듭니다.
   https://supabase.com
Db 패스워드 : rkrPqndlqslek~!

2. Supabase Dashboard > SQL Editor에서
   이 폴더의 cloud-setup.sql 전체를 붙여넣고 실행합니다.

3. Authentication 설정에서 Anonymous Sign-Ins를 활성화합니다.
   이 앱은 이메일 회원가입 대신 각 기기를 익명 사용자로 인식합니다.

4. Supabase 프로젝트의 Connect 화면에서 아래 두 값을 확인합니다.
   - Project URL
https://ovavdolxfaicfkxwmkhh.supabase.co
   - Publishable key (구형 프로젝트라면 anon key도 사용 가능)
sb_publishable_n6bdc5JiACks-bvWXTmgKw_GbIEoaWe

5. 웹에 배포한 같이가계부를 처음 열고 위 두 값을 입력합니다.

6. 가계부를 만든 뒤 설정 > 공유에서 '초대링크 복사'를 누르고
   같이 쓸 사람에게 보내면 됩니다.
   초대링크로 들어오면 Supabase 연결정보와 초대코드가 자동 입력됩니다.

[웹 배포]

이 폴더 전체를 정적 웹호스팅에 올리면 됩니다.
예: Cloudflare Pages, GitHub Pages, Netlify 등
index.html이 시작 파일입니다.

홈 화면에 앱처럼 설치하려면 HTTPS 주소로 접속한 뒤
- iPhone Safari: 공유 > 홈 화면에 추가
- Android Chrome: 메뉴 > 홈 화면에 추가 / 앱 설치

[업데이트할 때]

같은 웹 주소에 새 버전 파일을 덮어씌우면 됩니다.
가계부 데이터는 Supabase DB에 있으므로 앱 파일 업데이트와 분리되어 있습니다.
가능하면 URL(도메인/경로)은 그대로 유지하세요. 그러면 기기의 연결 설정도 유지됩니다.

[주의]

- cloud-setup.sql에는 브라우저에 넣으면 안 되는 service_role/secret key가 필요하지 않습니다.
- 앱에는 Publishable key만 사용합니다.
- 브라우저 저장공간을 완전히 지우면 익명 사용자 세션이 사라집니다.
  이 경우 기존 가계부의 초대코드/링크로 다시 참여하면 됩니다.
- 데이터 충돌 방지를 위해 revision 기반 저장 + 거래 ID 병합 로직이 들어 있습니다.
- 인터넷이 끊긴 동안 입력한 내용은 기기 사본에 남고, 연결이 돌아오면 동기화를 재시도합니다.

파일 설명
- index.html          앱 시작 파일
- app.js              화면/정산/공유/동기화 로직
- styles.css          스타일
- manifest.json       PWA 설정
- sw.js               오프라인 캐시
- cloud-setup.sql     Supabase DB/RLS/초대코드 설정
- README.txt          이 안내문
