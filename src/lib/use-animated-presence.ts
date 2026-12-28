import { useEffect, useState } from 'preact/hooks';

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Keeps a boolean-controlled overlay mounted long enough to play its CSS exit transition.
 */
export function useAnimatedPresence(
  open: boolean,
  exitMs: number = 220,
): { mounted: boolean; phase: 'enter' | 'exit' } {
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    if (!mounted) return;
    const delay = prefersReducedMotion() ? 0 : exitMs;
    if (delay <= 0) {
      setMounted(false);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), delay);
    return () => window.clearTimeout(timer);
  }, [open, mounted, exitMs]);

  return {
    mounted: open || mounted,
    phase: open ? 'enter' : 'exit',
  };
}

/**
 * Retains the last non-null value while playing a closing transition so fullscreen overlays
 * glide out smoothly without flashing empty content.
 */
export function useAnimatedValue<T>(
  value: T | null,
  exitMs: number = 240,
): { displayValue: T | null; phase: 'enter' | 'exit' } {
  const [cached, setCached] = useState<T | null>(value);

  useEffect(() => {
    if (value !== null) {
      setCached(value);
      return;
    }
    if (cached === null) return;
    const delay = prefersReducedMotion() ? 0 : exitMs;
    if (delay <= 0) {
      setCached(null);
      return;
    }
    const timer = window.setTimeout(() => setCached(null), delay);
    return () => window.clearTimeout(timer);
  }, [value, cached, exitMs]);

  return {
    displayValue: value ?? cached,
    phase: value !== null ? 'enter' : 'exit',
  };
}
