import { useCallback, useEffect, useState } from 'preact/hooks';

export type ThemeMode = 'dark' | 'light';

export const THEME_STORAGE_KEY = 'hwa-theme';
const THEME_EVENT = 'hwa:themechange';

export interface RippleOrigin {
  x: number;
  y: number;
}

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void) => {
    ready: Promise<void>;
    finished: Promise<void>;
  };
};

export function readStoredTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  try {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'light' || attr === 'dark') return attr;
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    if (window.matchMedia('(prefers-color-scheme: light)').matches) return 'light';
  } catch {
    // Ignore storage restriction
  }
  return 'dark';
}

export function applyThemeToDom(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  root.classList.toggle('dark', theme === 'dark');
  root.classList.toggle('light', theme === 'light');
  root.style.colorScheme = theme;

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', theme === 'light' ? '#eef2f7' : '#070b12');
  }

  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage restriction
  }

  window.dispatchEvent(new CustomEvent<ThemeMode>(THEME_EVENT, { detail: theme }));
}

export function getOriginFromEvent(event?: MouseEvent | PointerEvent | Event | null): RippleOrigin {
  if (typeof window === 'undefined') return { x: 0, y: 0 };
  if (event && 'currentTarget' in event && event.currentTarget instanceof HTMLElement) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      };
    }
  }
  if (event && 'clientX' in event && typeof event.clientX === 'number' && typeof event.clientY === 'number') {
    if (event.clientX > 0 || event.clientY > 0) {
      return { x: event.clientX, y: event.clientY };
    }
  }
  return { x: window.innerWidth - 36, y: 36 };
}

function runFallbackCircleReveal(nextTheme: ThemeMode, origin: RippleOrigin, endRadius: number): void {
  const overlay = document.createElement('div');
  overlay.setAttribute('aria-hidden', 'true');
  overlay.style.position = 'fixed';
  overlay.style.inset = '0';
  overlay.style.zIndex = '99999';
  overlay.style.pointerEvents = 'none';
  overlay.style.background = nextTheme === 'light' ? '#eef2f7' : '#070b12';
  overlay.style.clipPath = `circle(0px at ${origin.x}px ${origin.y}px)`;
  document.body.appendChild(overlay);

  const expand = overlay.animate(
    [
      { clipPath: `circle(0px at ${origin.x}px ${origin.y}px)`, opacity: 0.96 },
      { clipPath: `circle(${endRadius}px at ${origin.x}px ${origin.y}px)`, opacity: 0.96 },
    ],
    {
      duration: 420,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'forwards',
    },
  );

  expand.onfinish = () => {
    applyThemeToDom(nextTheme);
    const fade = overlay.animate([{ opacity: 0.96 }, { opacity: 0 }], {
      duration: 220,
      easing: 'ease-out',
      fill: 'forwards',
    });
    fade.onfinish = () => overlay.remove();
  };
}

/**
 * Toggle dark/light theme with a circular radial expansion animation
 * starting from the toggle button's coordinates (View Transitions API + clip-path: circle).
 */
export function transitionTheme(nextTheme: ThemeMode, origin?: RippleOrigin): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReducedMotion) {
    applyThemeToDom(nextTheme);
    return;
  }

  const pt = origin ?? { x: window.innerWidth - 36, y: 36 };
  const endRadius = Math.hypot(
    Math.max(pt.x, window.innerWidth - pt.x),
    Math.max(pt.y, window.innerHeight - pt.y),
  );

  const doc = document as DocumentWithViewTransition;
  if (typeof doc.startViewTransition === 'function') {
    document.documentElement.classList.add('hwa-theme-transitioning');
    const transition = doc.startViewTransition(() => {
      applyThemeToDom(nextTheme);
    });

    transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${pt.x}px ${pt.y}px)`,
              `circle(${endRadius}px at ${pt.x}px ${pt.y}px)`,
            ],
          },
          {
            duration: 560,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            pseudoElement: '::view-transition-new(root)',
          },
        );
      })
      .catch(() => {
        // Fallback already applied inside startViewTransition callback
      });

    transition.finished.finally(() => {
      document.documentElement.classList.remove('hwa-theme-transitioning');
    });
    return;
  }

  runFallbackCircleReveal(nextTheme, pt, endRadius);
}

export function useThemeMode() {
  const [theme, setTheme] = useState<ThemeMode>(() => readStoredTheme());

  useEffect(() => {
    setTheme(readStoredTheme());
    const onThemeChange = (ev: Event) => {
      const detail = (ev as CustomEvent<ThemeMode>).detail;
      if (detail === 'dark' || detail === 'light') {
        setTheme(detail);
      } else {
        setTheme(readStoredTheme());
      }
    };
    window.addEventListener(THEME_EVENT, onThemeChange);
    return () => window.removeEventListener(THEME_EVENT, onThemeChange);
  }, []);

  const toggleTheme = useCallback(
    (event?: MouseEvent | PointerEvent | Event | null) => {
      const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
      const origin = getOriginFromEvent(event);
      setTheme(next);
      transitionTheme(next, origin);
    },
    [theme],
  );

  const selectTheme = useCallback((next: ThemeMode, event?: MouseEvent | PointerEvent | Event | null) => {
    if (next === readStoredTheme()) return;
    const origin = getOriginFromEvent(event);
    setTheme(next);
    transitionTheme(next, origin);
  }, []);

  return { theme, toggleTheme, selectTheme };
}
