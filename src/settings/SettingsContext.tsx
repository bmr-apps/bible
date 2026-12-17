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
import { getThemeConfig } from "../api/client";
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
  resetSettings: () => void;
  /** 관리자가 테마 설정을 저장했을 때(bmr:theme-config)나 로그인 직후 목록을 다시 읽는다. */
  reloadThemes: () => Promise<void>;
};

const SettingsContext = createContext<SettingsValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(() =>
    typeof window === "undefined" ? DEFAULT_SETTINGS : loadSettings(),
  );
  // 관리자가 정한 테마 목록(순서·이름·숨김). 못 읽었으면 null — 기본 목록을 쓴다.
  const [themeConfig, setThemeConfig] = useState<ThemeConfig | null>(null);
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
      resetSettings,
      reloadThemes,
    }),
    [
      settings,
      themes,
      setTheme,
      setLanguage,
      setReader,
      setNotify,
      setReminderTime,
      resetSettings,
      reloadThemes,
    ],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsValue {
  const value = useContext(SettingsContext);
  if (!value) throw new Error("useSettings must be used inside SettingsProvider");
  return value;
}
