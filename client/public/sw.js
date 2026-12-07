// 홈 화면 앱 설치용 서비스 워커. 저장(캐시)은 하지 않고 늘 인터넷에서 받는다 (업데이트가 바로 보이게).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
