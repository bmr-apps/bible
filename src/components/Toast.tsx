import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

interface ToastAction {
  label: string;
  onAction: () => void | Promise<void>;
}

interface ToastState {
  message: string;
  action?: ToastAction;
  tone: "success" | "error" | "info";
}

interface ToastValue {
  showToast: (message: string, options?: { action?: ToastAction; tone?: ToastState["tone"] }) => void;
}

const ToastContext = createContext<ToastValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timer = useRef<number | null>(null);

  const clear = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const showToast = useCallback<ToastValue["showToast"]>(
    (message, options) => {
      clear();
      setToast({ message, action: options?.action, tone: options?.tone ?? "success" });
      timer.current = window.setTimeout(() => setToast(null), 6500);
    },
    [clear],
  );

  useEffect(() => clear, [clear]);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className="toast-region" aria-live="polite" role="status">
        {toast && (
          <div className={`toast toast-${toast.tone}`}>
            <span>{toast.message}</span>
            {toast.action && (
              <button
                type="button"
                className="toast-action"
                onClick={() => {
                  void toast.action?.onAction();
                  setToast(null);
                  clear();
                }}
              >
                {toast.action.label}
              </button>
            )}
            <button type="button" className="toast-close" aria-label="알림 닫기" onClick={() => setToast(null)}>
              ×
            </button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastValue {
  const value = useContext(ToastContext);
  if (!value) {
    throw new Error("useToast must be used inside ToastProvider");
  }
  return value;
}
