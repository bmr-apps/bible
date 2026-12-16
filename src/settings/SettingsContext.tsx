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
  saveSettings,
  type AppSettings,
  type NotifyId,
  type ReaderPrefs,
  type ThemeId,
} from "../lib/settings";
import { applyLanguage, type Lang } from "../lib/i18n";

type SettingsValue = {
  settings: AppSettings;
  setTheme: (theme: ThemeId) => void;
  setLanguage: (language: Lang) => void;
  setReader: (patch: Partial<ReaderPrefs>) => void;
  setNotify: (id: NotifyId, on: boolean) => void;
  setReminderTime: (time: string) => void;
  resetSettings: () => void;
};

const SettingsContext = createContext<SettingsValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(() =>
    typeof window === "undefined" ? DEFAULT_SETTINGS : loadSettings(),
  );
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
    () => ({ settings, setTheme, setLanguage, setReader, setNotify, setReminderTime, resetSettings }),
    [settings, setTheme, setLanguage, setReader, setNotify, setReminderTime, resetSettings],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsValue {
  const value = useContext(SettingsContext);
  if (!value) throw new Error("useSettings must be used inside SettingsProvider");
  return value;
}
