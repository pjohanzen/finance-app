"use client";

import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  LayoutDashboard,
  Split,
  BookOpen,
  ShoppingBag,
  Receipt,
  Settings,
  Plus,
  Sparkles,
} from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { DashboardView } from "@/components/DashboardView";
import { PaydayRouterView } from "@/components/PaydayRouterView";
import { LedgerView } from "@/components/LedgerView";
import { PlannedAndInflowsView } from "@/components/PlannedAndInflowsView";
import { BillsAndAutomationView } from "@/components/BillsAndAutomationView";
import { SettingsModal } from "@/components/SettingsModal";
import { QuickLogSheet, QuickLogMode } from "@/components/QuickLogSheet";
import { AssistantDrawer } from "@/components/ai/AssistantDrawer";
import { DataSafetyBanners } from "@/components/shell/DataSafetyBanners";
import { LoadingScreen } from "@/components/shell/LoadingScreen";
import { Button, IconButton } from "@/components/ui/Button";
import { useFocusRecovery } from "@/components/ui/focusRecovery";
import { SegmentedControl } from "@/components/ui/SegmentedControl";

const NAV_ITEMS = [
  {
    id: "dashboard",
    label: "Dashboard",
    shortLabel: "Summary",
    icon: LayoutDashboard,
  },
  { id: "router", label: "Payday Router", shortLabel: "Payday", icon: Split },
  { id: "ledger", label: "Ledger", shortLabel: "Ledger", icon: BookOpen },
  {
    id: "planned",
    label: "Planned & Inflows",
    shortLabel: "Planned",
    icon: ShoppingBag,
  },
  {
    id: "bills",
    label: "Bills & Subscriptions",
    shortLabel: "Bills",
    icon: Receipt,
  },
] as const;

/** The view lives in the address (#ledger), so reload and Back work. */
function useHashView() {
  const id = useSyncExternalStore(
    (onChange) => {
      window.addEventListener("hashchange", onChange);
      return () => window.removeEventListener("hashchange", onChange);
    },
    () => window.location.hash.slice(1),
    () => ""
  );
  return NAV_ITEMS.find((n) => n.id === id) ?? NAV_ITEMS[0];
}

function navigate(view: string) {
  window.location.hash = view;
}

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

export default function HomePage() {
  const { state, hydrated, updateSettings } = useFinance();
  const activeNav = useHashView();
  const activeId = activeNav.id;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quickLogOpen, setQuickLogOpen] = useState(false);
  const [quickLogMode, setQuickLogMode] = useState<QuickLogMode>("expense");
  const [assistantOpen, setAssistantOpen] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shownView = useRef(activeId);
  useFocusRecovery();

  const openQuickLog = (mode: QuickLogMode = "expense") => {
    setQuickLogMode(mode);
    setQuickLogOpen(true);
  };

  // A new view starts at its top, with keyboard and screen reader focus on its title.
  useEffect(() => {
    if (shownView.current === activeId) return;
    shownView.current = activeId;
    window.scrollTo(0, 0);
    headingRef.current?.focus({ preventScroll: true });
  }, [activeId]);

  // Ask the browser not to clear this site's storage once there is data to lose.
  const hasData = state.accounts.length > 0;
  useEffect(() => {
    if (hasData) void navigator.storage?.persist?.();
  }, [hasData]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && key === "k") {
        e.preventDefault();
        // Two dialogs at once would fight over the keyboard.
        if (!assistantOpen && document.querySelector('[role="dialog"]')) return;
        setAssistantOpen(!assistantOpen);
        return;
      }
      if (key !== "n" || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (isTyping(e.target) || document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      openQuickLog();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [assistantOpen]);

  const sidebarRow =
    "flex min-h-[38px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition active:scale-[0.98]";
  const sidebarIdle =
    "text-[var(--apple-text-secondary)] hover:bg-[var(--apple-hover)] hover:text-[var(--apple-text)]";

  return (
    <div className="flex min-h-dvh flex-col md:flex-row">
      <title>{`${activeNav.label} · Payday Router`}</title>
      <a
        href="#content"
        onClick={(e) => {
          e.preventDefault();
          headingRef.current?.focus();
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-[var(--apple-surface)] focus:px-4 focus:py-2 focus:text-sm focus:font-medium"
      >
        Skip to content
      </a>

      {/* Sidebar from md up */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col justify-between overflow-y-auto border-r border-[var(--apple-divider)] bg-[var(--apple-surface-translucent)] px-3 py-5 backdrop-blur-xl backdrop-saturate-180 md:flex">
        <div className="space-y-6">
          <div className="px-3">
            <div className="text-[15px] font-semibold tracking-tight">
              Payday Router
            </div>
            <div className="text-[11px] text-[var(--apple-text-secondary)]">
              Saved in this browser only
            </div>
          </div>

          <div className="space-y-2">
            <Button className="w-full" onClick={() => openQuickLog()}>
              <Plus className="h-4 w-4" strokeWidth={2} aria-hidden />
              Log Entry
              <kbd
                aria-hidden
                className="ml-1 rounded bg-white/20 px-1.5 py-0.5 font-mono text-[10px]"
              >
                N
              </kbd>
            </Button>
            <button
              type="button"
              onClick={() => setAssistantOpen(true)}
              className={`${sidebarRow} ${sidebarIdle}`}
            >
              <Sparkles className="h-[17px] w-[17px]" strokeWidth={1.75} />
              Assistant
              <kbd aria-hidden className="ml-auto font-mono text-[10px]">
                ⌘K
              </kbd>
            </button>
          </div>

          <nav aria-label="Main" className="space-y-0.5">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
              <a
                key={id}
                href={`#${id}`}
                aria-current={id === activeId ? "page" : undefined}
                className={`${sidebarRow} ${
                  id === activeId
                    ? "bg-[var(--apple-blue-subtle)] text-[var(--apple-blue-text)]"
                    : sidebarIdle
                }`}
              >
                <Icon className="h-[17px] w-[17px] shrink-0" strokeWidth={1.75} />
                {label}
              </a>
            ))}
          </nav>
        </div>

        <div className="mt-6 space-y-3 border-t border-[var(--apple-divider)] pt-4">
          <SegmentedControl
            layoutId="desktop-theme-toggle"
            label="Theme"
            size="sm"
            fullWidth
            value={state.settings.theme}
            onChange={(theme) => updateSettings({ theme })}
            options={[
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
          />
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className={`${sidebarRow} ${sidebarIdle}`}
          >
            <Settings className="h-[17px] w-[17px] shrink-0" strokeWidth={1.75} />
            Settings &amp; Backup
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar on phones. The page title sits below it. */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-[var(--apple-divider)] bg-[var(--apple-surface-translucent)] pb-1.5 pl-4 pr-2 pt-[max(0.375rem,env(safe-area-inset-top))] backdrop-blur-xl backdrop-saturate-180 md:hidden">
          <span className="text-[15px] font-semibold tracking-tight">
            Payday Router
          </span>
          <div className="flex items-center">
            <IconButton
              label="Open settings"
              onClick={() => setSettingsOpen(true)}
            >
              <Settings className="h-5 w-5" strokeWidth={1.75} />
            </IconButton>
            <IconButton
              label="Open assistant"
              onClick={() => setAssistantOpen(true)}
            >
              <Sparkles className="h-5 w-5" strokeWidth={1.75} />
            </IconButton>
            <IconButton
              label="Log entry"
              onClick={() => openQuickLog()}
              className="!text-[var(--apple-blue-text)]"
            >
              <Plus className="h-6 w-6" strokeWidth={2} />
            </IconButton>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 pb-28 sm:px-6 md:py-8 md:pb-12 lg:px-10">
          <div className="mx-auto max-w-4xl">
            <h1
              id="content"
              ref={headingRef}
              tabIndex={-1}
              className="mb-6 text-2xl font-semibold tracking-[-0.025em] !outline-none sm:text-[30px]"
            >
              {activeNav.label}
            </h1>

            {!hydrated ? (
              <LoadingScreen />
            ) : (
              <>
                <DataSafetyBanners />
                {activeId === "dashboard" && (
                  <DashboardView
                    onNavigate={navigate}
                    onOpenSettings={() => setSettingsOpen(true)}
                    onOpenQuickLog={openQuickLog}
                  />
                )}
                {activeId === "router" && (
                  <PaydayRouterView onNavigate={navigate} />
                )}
                {activeId === "ledger" && (
                  <LedgerView onOpenQuickLog={openQuickLog} />
                )}
                {activeId === "planned" && <PlannedAndInflowsView />}
                {activeId === "bills" && <BillsAndAutomationView />}
              </>
            )}
          </div>
        </main>
      </div>

      {/* Tab bar on phones */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[var(--apple-divider)] bg-[var(--apple-surface-translucent)] px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-xl backdrop-saturate-180 md:hidden"
      >
        {NAV_ITEMS.map(({ id, shortLabel, icon: Icon }) => (
          <a
            key={id}
            href={`#${id}`}
            aria-current={id === activeId ? "page" : undefined}
            className={`flex min-h-[44px] min-w-[56px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[10px] font-medium transition active:scale-95 ${
              id === activeId
                ? "text-[var(--apple-blue-text)]"
                : "text-[var(--apple-text-secondary)]"
            }`}
          >
            <Icon
              className="h-5 w-5"
              strokeWidth={id === activeId ? 2 : 1.6}
              aria-hidden
            />
            {shortLabel}
          </a>
        ))}
      </nav>

      <QuickLogSheet
        open={quickLogOpen}
        initialMode={quickLogMode}
        onClose={() => setQuickLogOpen(false)}
      />
      <AssistantDrawer
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
      />
      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
