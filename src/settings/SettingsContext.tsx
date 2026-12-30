import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_SETTINGS,
  applyReaderPrefs,
  applyTheme,
  loadSettings,
  normalizeThemeConfig,
  saveSettings,
  visibleThemes,
  type AppSettings,
  type NotifyId,
  type ReaderPrefs,
  type ThemeConfig,
  type ThemeId,
  type ThemeOption,
} from "../lib/settings";
import { getThemeConfig, getNavConfig, getSiteDisplayConfig } from "../api/client";
import { DEFAULT_NAV_CONFIG, type NavConfig } from "../lib/nav";
import {
  DEFAULT_SITE_DISPLAY,
  normalizeSiteDisplay,
  setSiteDisplay as applySiteDisplay,
  siteDisplay as readSiteDisplay,
  type SiteDisplayConfig,
} from "../lib/site-display";
import { applyLanguage, type Lang } from "../lib/i18n";

type SettingsValue = {
  settings: AppSettings;
  /** 설정 창에 보일 테마 목록 — 관리자가 정한 순서·이름·숨김을 따른다. */
  themes: ThemeOption[];
  setTheme: (theme: ThemeId) => void;
  setLanguage: (language: Lang) => void;
  setReader: (patch: Partial<ReaderPrefs>) => void;
  setNotify: (id: NotifyId, on: boolean) => void;
  setReminderTime: (time: string) => void;
  /** 사이드바 아래 '진행 중인 목표읽기' 목표 카드 표시 여부(개인 설정) */
  setShowSidebarGoal: (on: boolean) => void;
  resetSettings: () => void;
  /** 관리자가 테마 설정을 저장했을 때(bmr:theme-config)나 로그인 직후 목록을 다시 읽는다. */
  reloadThemes: () => Promise<void>;
  /** 관리자가 정한 사이트 표시 설정(닉네임 사용 여부·카드 불투명도). */
  siteDisplay: SiteDisplayConfig;
  /** 관리자가 저장했을 때(bmr:site-display)나 로그인 직후 값을 다시 읽는다. */
  reloadSiteDisplay: () => Promise<void>;
  /** 관리자가 정한 메뉴 순서·숨김·이름(nav_config.labels). 사이드바·관리자·설정 화면이 함께 쓴다. */
  navConfig: NavConfig;
  /** 관리자가 [메뉴 설정]을 저장하면(bmr:nav)나 로그인 직후 메뉴 설정을 다시 읽는다. */
  reloadNav: () => Promise<void>;
};

const SettingsContext = createContext<SettingsValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(() =>
    typeof window === "undefined" ? DEFAULT_SETTINGS : loadSettings(),
  );
  // 관리자가 정한 테마 목록(순서·이름·숨김). 못 읽었으면 null — 기본 목록을 쓴다.
  const [themeConfig, setThemeConfig] = useState<ThemeConfig | null>(null);
  // 관리자가 정한 사이트 표시 설정(닉네임 사용·카드 불투명도). 앱을 열 때의 마지막 값을 먼저 쓴다.
  const [siteDisplay, setSiteDisplay] = useState<SiteDisplayConfig>(() =>
    typeof window === "undefined" ? DEFAULT_SITE_DISPLAY : readSiteDisplay(),
  );
  // 관리자가 정한 메뉴 설정(순서·숨김·이름). 못 읽었으면 기본값 — 기본 이름을 쓴다.
  const [navConfig, setNavConfig] = useState<NavConfig>(DEFAULT_NAV_CONFIG);
  // 화면을 열 때의 언어 — 실행 중에 언어가 바뀌면 화면 글자를 처음부터 다시 그려야 한다.
  const bootLanguage = useRef<Lang>(settings.language);

  // 값이 바뀌면 저장하고 곧바로 화면에 입힌다.
  useEffect(() => {
    saveSettings(settings);
    applyTheme(settings.theme);
    applyReaderPrefs(settings.reader);
  }, [settings]);

  // 언어가 바뀌면(설정 저장이 끝난 뒤) 화면을 새로 고쳐 처음부터 그 언어로 그린다.
  useEffect(() => {
    if (settings.language === bootLanguage.current) return;
    applyLanguage(settings.language);
    window.setTimeout(() => window.location.reload(), 80);
  }, [settings.language]);

  const reloadThemes = useCallback(async () => {
    // 로그인 전이거나 DB 함수가 아직 없으면 오류가 난다 — 기본 목록으로 조용히 넘어간다.
    const loaded = await getThemeConfig().catch(() => null);
    if (loaded) setThemeConfig(loaded);
  }, []);

  // 관리자가 [테마 설정]을 저장하면(bmr:theme-config) 이 화면도 바로 다시 읽는다.
  useEffect(() => {
    const onConfig = () => void reloadThemes();
    window.addEventListener("bmr:theme-config", onConfig);
    return () => window.removeEventListener("bmr:theme-config", onConfig);
  }, [reloadThemes]);

  const reloadSiteDisplay = useCallback(async () => {
    // 로그인 전이거나 DB 함수가 아직 없으면 오류가 난다 — 지금 값을 그대로 둔다.
    const loaded = await getSiteDisplayConfig().catch(() => null);
    if (!loaded) return;
    // html 의 --card-alpha 와 이 브라우저 저장값도 함께 맞춘다.
    applySiteDisplay(loaded);
    setSiteDisplay(normalizeSiteDisplay(loaded));
  }, []);

  // 관리자가 [사이트 표시 설정]을 저장하면(bmr:site-display) 모든 화면이 바로 다시 읽는다.
  useEffect(() => {
    const onSiteDisplay = () => void reloadSiteDisplay();
    window.addEventListener("bmr:site-display", onSiteDisplay);
    return () => window.removeEventListener("bmr:site-display", onSiteDisplay);
  }, [reloadSiteDisplay]);

  const reloadNav = useCallback(async () => {
    // 로그인 전이거나 DB 함수가 아직 없으면 오류가 난다 — 기본 이름을 그대로 쓴다.
    const loaded = await getNavConfig().catch(() => null);
    if (loaded) setNavConfig(loaded);
  }, []);

  // 관리자가 [메뉴 설정]을 저장하면(bmr:nav) 사이드바·관리자·설정 화면이 바로 다시 읽는다.
  useEffect(() => {
    const onNav = () => void reloadNav();
    window.addEventListener("bmr:nav", onNav);
    return () => window.removeEventListener("bmr:nav", onNav);
  }, [reloadNav]);

  // 숨겨진 테마를 쓰고 있었다면 보이는 테마로 안전하게 옮긴다(맨 앞 테마).
  useEffect(() => {
    if (!themeConfig) return;
    const { hidden } = normalizeThemeConfig(themeConfig);
    if (!hidden.has(settings.theme)) return;
    const fallback = visibleThemes(themeConfig)[0]?.id ?? DEFAULT_SETTINGS.theme;
    setSettings((current) => ({ ...current, theme: fallback }));
  }, [themeConfig, settings.theme]);

  const themes = useMemo(() => visibleThemes(themeConfig), [themeConfig]);

  const setTheme = useCallback((theme: ThemeId) => {
    setSettings((current) => ({ ...current, theme }));
  }, []);

  const setLanguage = useCallback((language: Lang) => {
    setSettings((current) => (current.language === language ? current : { ...current, language }));
  }, []);

  const setReader = useCallback((patch: Partial<ReaderPrefs>) => {
    setSettings((current) => ({ ...current, reader: { ...current.reader, ...patch } }));
  }, []);

  const setNotify = useCallback((id: NotifyId, on: boolean) => {
    setSettings((current) => ({ ...current, notify: { ...current.notify, [id]: on } }));
  }, []);

  const setReminderTime = useCallback((time: string) => {
    setSettings((current) => ({ ...current, reminderTime: time }));
  }, []);

  const setShowSidebarGoal = useCallback((on: boolean) => {
    setSettings((current) => (current.showSidebarGoal === on ? current : { ...current, showSidebarGoal: on }));
  }, []);

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
  }, []);

  const value = useMemo<SettingsValue>(
    () => ({
      settings,
      themes,
      setTheme,
      setLanguage,
      setReader,
      setNotify,
      setReminderTime,
      setShowSidebarGoal,
      resetSettings,
      reloadThemes,
      siteDisplay,
      reloadSiteDisplay,
      navConfig,
      reloadNav,
    }),
    [
      settings,
      themes,
      setTheme,
      setLanguage,
      setReader,
      setNotify,
      setReminderTime,
      setShowSidebarGoal,
      resetSettings,
      reloadThemes,
      siteDisplay,
      reloadSiteDisplay,
      navConfig,
      reloadNav,
    ],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsValue {
  const value = useContext(SettingsContext);
  if (!value) throw new Error("useSettings must be used inside SettingsProvider");
  return value;
}
