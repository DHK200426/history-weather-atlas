import type { RefObject } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(', ');

/** Module-level stack so nested dialogs (e.g. EventDetailView -> TrustDrawer) trap cleanly. */
const activeTrapStack: HTMLElement[] = [];

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') return false;
    if (el.closest('[inert], [aria-hidden="true"]')) {
      // Allow elements whose ancestor inside container is NOT inert/hidden
      let cur: HTMLElement | null = el;
      while (cur && cur !== container) {
        if (cur.hasAttribute('inert') || cur.getAttribute('aria-hidden') === 'true') return false;
        cur = cur.parentElement;
      }
    }
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    return el.offsetParent !== null || style.position === 'fixed';
  });
}

/**
 * Traps keyboard Tab navigation inside a dialog container while active,
 * moves initial focus in, and restores focus to the previous element on close.
 */
export function useFocusTrap(
  active: boolean,
  containerRef: RefObject<HTMLElement>,
  initialFocusRef?: RefObject<HTMLElement>,
): void {
  const prevFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!active || typeof document === 'undefined') return;
    const container = containerRef.current;
    if (!container) return;

    prevFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    activeTrapStack.push(container);

    // Move initial focus inside the container
    const focusInitial = () => {
      if (activeTrapStack[activeTrapStack.length - 1] !== container) return;
      const preferred = initialFocusRef?.current;
      if (preferred && container.contains(preferred) && preferred.isConnected) {
        preferred.focus({ preventScroll: true });
        return;
      }
      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus({ preventScroll: true });
      } else {
        if (!container.hasAttribute('tabindex')) {
          container.setAttribute('tabindex', '-1');
        }
        container.focus({ preventScroll: true });
      }
    };

    const rafId = window.requestAnimationFrame(focusInitial);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      if (activeTrapStack[activeTrapStack.length - 1] !== container) return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const current = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (!current || !container.contains(current) || current === first) {
          e.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (!current || !container.contains(current) || current === last) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    };

    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown, true);

      const idx = activeTrapStack.lastIndexOf(container);
      if (idx !== -1) activeTrapStack.splice(idx, 1);

      const toRestore = prevFocusedRef.current;
      prevFocusedRef.current = null;

      if (toRestore && toRestore.isConnected) {
        // Defer one tick so parent `inert` removal flushes before restoring focus
        window.setTimeout(() => {
          const topTrap = activeTrapStack[activeTrapStack.length - 1];
          if ((!topTrap || topTrap.contains(toRestore)) && toRestore.isConnected) {
            toRestore.focus({ preventScroll: true });
          }
        }, 0);
      }
    };
  }, [active, containerRef, initialFocusRef]);
}
