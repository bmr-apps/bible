import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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

type SettingsValue = {
  settings: AppSettings;
  setTheme: (theme: ThemeId) => void;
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

  // 값이 바뀌면 저장하고 곧바로 화면에 입힌다.
  useEffect(() => {
    saveSettings(settings);
    applyTheme(settings.theme);
    applyReaderPrefs(settings.reader);
  }, [settings]);

  const setTheme = useCallback((theme: ThemeId) => {
    setSettings((current) => ({ ...current, theme }));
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
    () => ({ settings, setTheme, setReader, setNotify, setReminderTime, resetSettings }),
    [settings, setTheme, setReader, setNotify, setReminderTime, resetSettings],
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsValue {
  const value = useContext(SettingsContext);
  if (!value) throw new Error("useSettings must be used inside SettingsProvider");
  return value;
}
