"use client";

import { useEffect } from "react";

/** The control last focused on the page itself, then everything around it. */
let trail: HTMLElement[] = [];

/**
 * Moves focus back to where the user last was on the page, or to the closest part of
 * it that is still there.
 */
export function recoverFocus() {
  const places = trail.filter((el, i) =>
    // Returning to a text field could open the keyboard on a phone.
    i === 0 ? !el.matches("input, textarea") : el.matches("li, section")
  );
  for (const el of [...places, document.getElementById("content")]) {
    if (!el?.isConnected) continue;
    if (el !== trail[0] && !el.hasAttribute("tabindex")) el.tabIndex = -1;
    el.focus({ preventScroll: true });
    if (document.activeElement === el) return;
  }
}

/**
 * When a focused control is removed, such as the Delete button of a row, the browser
 * drops focus to the top of the page. This keeps a keyboard user in place.
 */
export function useFocusRecovery() {
  useEffect(() => {
    let current: Element | null = null;

    const onFocusIn = ({ target }: FocusEvent) => {
      if (!(target instanceof HTMLElement)) return;
      current = target;
      // Sheets and the toast come and go, so nothing in them is worth returning to.
      if (target.closest('[role="dialog"], [data-toast]')) return;
      trail = [];
      for (
        let el: HTMLElement | null = target;
        el && el !== document.body;
        el = el.parentElement
      ) {
        trail.push(el);
      }
    };
    // A click on something else means the user left on purpose.
    const onPointerDown = ({ target }: PointerEvent) => {
      if (target instanceof Node && !current?.contains(target)) current = null;
    };
    const observer = new MutationObserver(() => {
      if (!current || current.isConnected) return;
      if (document.activeElement !== document.body) return;
      current = null;
      const sheet = document.querySelector<HTMLElement>(
        '[role="dialog"][aria-modal="true"]'
      );
      if (sheet) sheet.focus();
      else recoverFocus();
    });

    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("pointerdown", onPointerDown, true);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("pointerdown", onPointerDown, true);
      observer.disconnect();
    };
  }, []);
}
