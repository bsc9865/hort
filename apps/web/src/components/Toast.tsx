import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export interface ToastOptions {
  action?: { label: string; onClick: () => void };
  durationMs?: number;
}

type ShowToast = (message: string, options?: ToastOptions) => void;

const ToastContext = createContext<ShowToast>(() => undefined);

interface ToastState extends ToastOptions {
  text: string;
  key: number;
}

/**
 * Short messages, announced politely to screen readers. The timer pauses while the toast is
 * hovered or focused, so its action (e.g. "Undo") stays usable with keyboard and screen readers.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const [paused, setPaused] = useState(false);
  const remaining = useRef(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const show = useCallback<ShowToast>((text, options = {}) => {
    remaining.current = options.durationMs ?? (options.action ? 8000 : 4000);
    setToast({ ...options, text, key: Date.now() });
  }, []);

  // Pause while hovered or focused (native listeners: this is timing, not an interaction).
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const pause = () => {
      setPaused(true);
    };
    const resume = () => {
      setPaused(false);
    };
    element.addEventListener('mouseenter', pause);
    element.addEventListener('mouseleave', resume);
    element.addEventListener('focusin', pause);
    element.addEventListener('focusout', resume);
    return () => {
      element.removeEventListener('mouseenter', pause);
      element.removeEventListener('mouseleave', resume);
      element.removeEventListener('focusin', pause);
      element.removeEventListener('focusout', resume);
    };
  }, [toast]);

  useEffect(() => {
    if (!toast || paused) return;
    const started = Date.now();
    const timer = setTimeout(() => {
      setToast(null);
    }, remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current -= Date.now() - started;
    };
  }, [toast, paused]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-6 flex justify-center px-4"
      >
        {toast ? (
          <div
            key={toast.key}
            ref={containerRef}
            className="pointer-events-auto flex items-center gap-4 rounded-lg bg-fg px-4 py-2 text-sm text-bg shadow-lg"
          >
            <span>{toast.text}</span>
            {toast.action ? (
              <button
                type="button"
                className="rounded px-2 py-1 font-semibold underline underline-offset-2 hover:bg-bg/10"
                onClick={() => {
                  toast.action?.onClick();
                  setToast(null);
                  setPaused(false);
                }}
              >
                {toast.action.label}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ShowToast {
  return useContext(ToastContext);
}
