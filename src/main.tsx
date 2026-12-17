import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './auth/AuthContext';
import { AdminModeProvider } from './auth/AdminModeContext';
import { ToastProvider } from './components/Toast';
import { SettingsProvider } from './settings/SettingsContext';
import { bootAppearance } from './lib/settings';
import { bootSiteDisplay } from './lib/site-display';
import { applyLanguage, startAutoTranslate } from './lib/i18n';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/global.css';

// 첫 화면부터 고른 테마·언어로 그린다(깜빡임 방지).
const settings = bootAppearance();
// 관리자가 정한 카드 불투명도도 마지막 값으로 먼저 입힌다(로그인 뒤 DB 값으로 다시 맞춘다).
bootSiteDisplay();
applyLanguage(settings.language);
startAutoTranslate();

// 앱 주소가 https://apps.bmrschool.net/bible/ 이므로 라우터 기준 경로도 '/bible' 이다.
const basename = import.meta.env.BASE_URL.replace(/\/$/, '');

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={basename}>
      <SettingsProvider>
        <AuthProvider>
          <AdminModeProvider>
            <ToastProvider>
              <App />
            </ToastProvider>
          </AdminModeProvider>
        </AuthProvider>
      </SettingsProvider>
    </BrowserRouter>
  </StrictMode>,
);
