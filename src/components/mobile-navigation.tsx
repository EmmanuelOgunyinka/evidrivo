"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import styles from "./mobile-navigation.module.css";

/** Nonmodal disclosure: links use ordinary Tab navigation; the page remains scrollable. */
export function MobileNavigation({ label, children }: { label: string; children: ReactNode }) {
  // Route changes remount the disclosure, clearing state and listeners even
  // when navigation was initiated elsewhere in the persistent faculty layout.
  const pathname = usePathname();
  return <NavigationDisclosure key={pathname} label={label}>{children}</NavigationDisclosure>;
}

function NavigationDisclosure({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const focusInNav = useRef(false);
  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) toggle.current?.focus();
  }, []);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 761px)");
    function resize() {
      if (!desktop.matches) {
        // Desktop links are hidden when the mobile disclosure is closed.
        // Keep keyboard users on a visible control across the breakpoint.
        close((root.current?.contains(document.activeElement) ?? false) ||
          (focusInNav.current && document.activeElement === document.body));
        return;
      }
      if (document.activeElement === toggle.current || document.activeElement?.getAttribute("data-nav-close") === id ||
        (focusInNav.current && document.activeElement === document.body)) {
        root.current?.querySelector<HTMLAnchorElement>("a")?.focus();
      }
      close();
    }
    desktop.addEventListener("change", resize);
    return () => {
      desktop.removeEventListener("change", resize);
    };
  }, [close, id]);

  useEffect(() => {
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) {
        // A click on a focusable outside control will take focus normally.
        if (open) close(root.current?.contains(document.activeElement) ?? false);
        // Clear after focus restoration so outside pointer intent cannot
        // leave stale history for a later breakpoint change.
        focusInNav.current = false;
      }
    }
    const routeChange = () => close();
    document.addEventListener("pointerdown", outside);
    window.addEventListener("hashchange", routeChange);
    window.addEventListener("popstate", routeChange);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("hashchange", routeChange);
      window.removeEventListener("popstate", routeChange);
    };
  }, [open, close]);

  return <nav ref={root} aria-label={label} className={styles.navigation}
    onKeyDown={event => { if (event.key === "Escape" && open) { event.preventDefault(); close(true); } }}
    onFocus={() => { focusInNav.current = true; }}
    onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) {
        // Hiding a focused desktop link can blur to null before matchMedia
        // fires. Retain that fact for the resize focus handoff.
        if (event.relatedTarget) focusInNav.current = false;
        close();
      }
    }}>
    <button ref={toggle} type="button" className={styles.toggle} aria-label="Toggle navigation"
      aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d={open ? "M6 6l12 12M6 18L18 6" : "M4 6h16M4 12h16M4 18h16"} />
      </svg><span>Menu</span>
    </button>
    <div id={id} className={`${styles.panel} ${open ? styles.open : ""}`}
      onClick={event => {
        if (event.target instanceof Element && event.target.closest("a,button[type='submit']")) close();
      }}>
      {children}
      <button type="button" data-nav-close={id} className={styles.close} onClick={() => close(true)}>Close navigation</button>
    </div>
  </nav>;
}
