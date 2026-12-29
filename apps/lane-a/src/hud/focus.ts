import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/** Whether this window receives the keyboard. The shortcuts do nothing while another window has it. */
export function useWindowFocus(): boolean {
  const [focused, setFocused] = useState(() => document.hasFocus());
  useEffect(() => {
    const update = () => setFocused(document.hasFocus());
    const lost = () => setFocused(false);
    const gained = () => setFocused(true);
    update();
    window.addEventListener("blur", lost);
    window.addEventListener("focus", gained);
    return () => {
      window.removeEventListener("blur", lost);
      window.removeEventListener("focus", gained);
    };
  }, []);
  return focused;
}

/**
 * When the focused control is removed (a revealed step, an accepted suggestion), the browser sends focus back to the
 * top of the page. This moves it to the section the control was in, or to `fallback` outside any section.
 * Pointer users are left alone, because `Enter` must keep accepting suggestions, and dialogs restore focus themselves.
 */
export function useKeepFocus(fallback: RefObject<HTMLElement | null>): void {
  const last = useRef<{ element: Element; home: HTMLElement | null } | null>(null);

  useEffect(() => {
    const onFocusIn = ({ target }: FocusEvent) => {
      last.current =
        target instanceof Element && !target.closest("dialog") ? { element: target, home: target.closest("section") } : null;
    };
    const onClick = (e: MouseEvent) => {
      if (e.detail > 0) last.current = null;
    };
    document.addEventListener("focusin", onFocusIn);
    // Capture, so it runs before the click changes anything.
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  useLayoutEffect(() => {
    if (!last.current || last.current.element.isConnected) return;
    const { home } = last.current;
    last.current = null;
    if (document.activeElement === document.body) (home ?? fallback.current)?.focus({ preventScroll: true });
  });
}
