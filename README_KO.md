# MY LINKS — 개인용 바로가기 사이트

다크 프리미엄 / 카테고리형 / AI 로고 생성 기능을 갖춘 정적 웹앱 시작 프로젝트입니다.

## 현재 구현된 기능
- 사이트 URL 입력 및 파비콘 자동 가져오기
- 카테고리 추가 및 삭제
- 바로가기 추가 / 수정 / 삭제
- 사이트·카테고리 검색
- 모바일 반응형 레이아웃
- Firebase Google 로그인 및 Firestore 실시간 동기화 (AI 로고는 WebP 별도 문서 저장)
- Netlify Functions 기반 AI 로고 생성 연결부

## 1. Firebase 설정
1. Firebase Console에서 프로젝트를 만듭니다.
2. Authentication → Sign-in method에서 Google 로그인을 활성화합니다.
3. Firestore Database를 생성합니다. (Firebase Storage는 필요하지 않습니다.)
4. 프로젝트 설정 → 내 앱 → 웹 앱을 등록하고 설정값을 복사합니다.
5. `firebase-config.js`의 `YOUR_...` 값을 실제 설정값으로 바꿉니다.
6. Firebase Authentication의 승인된 도메인에 Netlify 배포 도메인을 추가합니다.

### Firestore 보안 규칙
로그인한 사용자가 본인 UID 문서와 AI 로고 하위 문서만 읽고 쓸 수 있도록 다음 규칙을 적용합니다.

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
      match /logos/{siteId} {
        allow read, write: if request.auth != null && request.auth.uid == userId;
      }
    }
  }
}
```
AI 로고는 256px 이하 WebP로 압축한 뒤 `users/{userId}/logos/{siteId}` 문서에 저장합니다. 로고별 문서를 분리해 사용자 데이터 문서의 1MiB 제한을 피하고, 실시간 구독으로 기기 간 동기화합니다.

## 2. AI 로고 설정
1. OpenAI API 키를 준비합니다. ChatGPT 구독과 API 과금은 별개일 수 있습니다.
2. Netlify 사이트 → Site configuration → Environment variables에 `OPENAI_API_KEY`를 추가합니다.
3. 재배포합니다.

API 키를 `app.js`나 `firebase-config.js`에 넣지 마세요. 서버 함수 환경변수로만 보관합니다.

AI 로고는 Netlify Function에서 생성한 뒤 브라우저에서 최대 256×256 WebP로 압축합니다. 로그인 상태에서는 로고 데이터를 Firestore의 사용자별 `logos` 하위 컬렉션에 저장하고 실시간 구독으로 PC·모바일에 동기화합니다. Firebase Storage는 사용하지 않습니다.

## 3. Netlify 배포
1. 압축을 풀고 GitHub 저장소에 업로드합니다.
2. Netlify에서 해당 저장소를 Import합니다.
3. Build command는 비워 두고 Publish directory는 `.` 로 둡니다.
4. `netlify.toml`에 지정된 Functions 경로가 자동 적용됩니다.
5. Firebase 설정 및 환경변수를 완료한 뒤 배포합니다.

## 중요
- Firebase 설정 전에는 로그인/클라우드 동기화가 작동하지 않고, 브라우저 로컬 미리보기로 동작합니다.
- AI 로고 생성은 Netlify 배포 및 `OPENAI_API_KEY` 설정 후 작동합니다.
- AI 로고의 다중 기기 동기화를 위해 Firestore `users/{userId}/logos/{siteId}` 하위 컬렉션 규칙이 필요합니다. Firebase Storage는 필요하지 않습니다.
- Google Favicon 서비스는 로고를 제공하지 않는 사이트에서 누락되거나 다른 아이콘을 반환할 수 있습니다.
