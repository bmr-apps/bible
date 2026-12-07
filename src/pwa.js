// 서비스 워커 등록 — 범위는 이 앱(/bible/) 안으로만
export function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js', { scope: '/bible/' }).catch((e) => {
      console.warn('서비스 워커를 등록하지 못했어요', e?.message || e);
    });
  });
}

// 홈 화면에 추가 안내(설치 배너를 띄울 수 있는 브라우저)
let deferred = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; window.dispatchEvent(new CustomEvent('pwa-installable')); });
export function canInstall() { return Boolean(deferred); }
export async function promptInstall() {
  if (!deferred) return false;
  deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  return outcome === 'accepted';
}
registerSW();
