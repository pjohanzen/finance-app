"use client";

import React, { useEffect, useState } from "react";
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
import { SegmentedControl } from "@/components/ui/SegmentedControl";

type NavTab = "dashboard" | "router" | "ledger" | "planned" | "bills";

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  {
    id: "dashboard",
    label: "Dashboard",
    shortLabel: "Summary",
    icon: LayoutDashboard,
  },
  {
    id: "router",
    label: "Payday Router",
    shortLabel: "Payday",
    icon: Split,
  },
  {
    id: "ledger",
    label: "Ledger",
    shortLabel: "Ledger",
    icon: BookOpen,
  },
  {
    id: "planned",
    label: "Planned & Inflows",
    shortLabel: "Planned",
    icon: ShoppingBag,
  },
  {
    id: "bills",
    label: "Bills & Automation",
    shortLabel: "Bills",
    icon: Receipt,
  },
];

export default function HomePage() {
  const { state, hydrated, updateSettings } = useFinance();
  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quickLogOpen, setQuickLogOpen] = useState(false);
  const [quickLogMode, setQuickLogMode] = useState<QuickLogMode>("expense");
  const [assistantOpen, setAssistantOpen] = useState(false);

  const openQuickLog = (mode: QuickLogMode = "expense") => {
    setQuickLogMode(mode);
    setQuickLogOpen(true);
  };

  // Global 'N' shortcut (QuickLog) and 'Cmd+K' / 'Ctrl+K' shortcut (Gemini Assistant)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        setAssistantOpen((prev) => !prev);
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== "n" && e.key !== "N") return;
      if (settingsOpen || quickLogOpen || assistantOpen) return;

      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target.isContentEditable
        ) {
          return;
        }
      }

      e.preventDefault();
      openQuickLog("expense");
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [settingsOpen, quickLogOpen, assistantOpen]);

  const handleNavigate = (tab: string) => {
    if (
      tab === "dashboard" ||
      tab === "router" ||
      tab === "ledger" ||
      tab === "planned" ||
      tab === "bills"
    ) {
      setActiveTab(tab);
    }
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="flex min-h-screen flex-col bg-[var(--apple-canvas)] text-[var(--apple-text)] md:flex-row">
      {/* Desktop macOS Translucent Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col justify-between border-r border-[var(--apple-divider)] bg-[var(--apple-surface-translucent)] px-3 py-5 backdrop-blur-xl backdrop-saturate-180 md:flex">
        <div className="space-y-6">
          <div className="flex items-center justify-between px-2.5">
            <div>
              <div className="text-[15px] font-semibold tracking-tight text-[var(--apple-text)]">
                Payday Router
              </div>
              <div className="text-[11px] text-[var(--apple-text-secondary)]">
                Local-First Finance
              </div>
            </div>
          </div>

          <div className="space-y-2 px-1">
            <button
              onClick={() => openQuickLog("expense")}
              className="flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--apple-blue)] px-3 text-[13px] font-medium text-white transition hover:bg-[var(--apple-blue-hover)] active:scale-[0.98]"
              title="Quick log expense or transfer (Shortcut: N)"
            >
              <Plus className="h-4 w-4" strokeWidth={2} />
              <span>Log Entry</span>
              <kbd className="ml-1 rounded bg-white/20 px-1.5 py-0.5 font-mono text-[10px]">
                N
              </kbd>
            </button>
            <button
              onClick={() => setAssistantOpen(true)}
              className="flex min-h-[36px] w-full items-center justify-between rounded-xl bg-[var(--apple-fill-subtle)] px-3 text-xs font-medium text-[var(--apple-text)] transition hover:bg-[var(--apple-fill)] active:scale-[0.98]"
              title="Open Gemini AI Assistant (Cmd+K / Ctrl+K)"
            >
              <span className="inline-flex items-center gap-1.5">
                <Sparkles
                  className="h-3.5 w-3.5 text-[var(--apple-blue)]"
                  strokeWidth={1.75}
                />
                <span>Ask Gemini</span>
              </span>
              <kbd className="rounded bg-[var(--apple-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--apple-text-secondary)]">
                ⌘K
              </kbd>
            </button>
          </div>

          <nav className="space-y-0.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`flex min-h-[38px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium transition active:scale-[0.98] ${
                    active
                      ? "bg-[var(--apple-blue-subtle)] text-[var(--apple-blue)]"
                      : "text-[var(--apple-text-secondary)] hover:bg-[var(--apple-hover)] hover:text-[var(--apple-text)]"
                  }`}
                >
                  <Icon className="h-[17px] w-[17px] shrink-0" strokeWidth={1.75} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 border-t border-[var(--apple-divider)] pt-4">
          <SegmentedControl
            layoutId="desktop-theme-toggle"
            label="Theme"
            size="sm"
            fullWidth
            value={state.settings.theme}
            onChange={(val) => updateSettings({ theme: val })}
            options={[
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
          />
          <button
            onClick={() => setSettingsOpen(true)}
            className="flex min-h-[38px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium text-[var(--apple-text-secondary)] transition hover:bg-[var(--apple-hover)] hover:text-[var(--apple-text)] active:scale-[0.98]"
          >
            <Settings className="h-[17px] w-[17px] shrink-0" strokeWidth={1.75} />
            <span>Settings &amp; Backup</span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Translucent Top Navigation Bar (Mobile + Compact Desktop) */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[var(--apple-divider)] bg-[var(--apple-surface-translucent)] px-4 backdrop-blur-xl backdrop-saturate-180 md:hidden">
          <span className="text-[15px] font-semibold tracking-tight text-[var(--apple-text)]">
            {activeNav.label}
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setAssistantOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--apple-blue-subtle)] text-[var(--apple-blue)] active:scale-95"
              aria-label="Open Gemini Assistant"
            >
              <Sparkles className="h-4 w-4" strokeWidth={1.75} />
            </button>
            <button
              onClick={() => openQuickLog("expense")}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-[var(--apple-blue)] px-3 text-xs font-medium text-white transition active:scale-95"
              aria-label="Log expense or transfer"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              <span>Log</span>
            </button>
            <button
              onClick={() => setSettingsOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--apple-fill-subtle)] text-[var(--apple-text-secondary)] active:scale-95"
              aria-label="Open settings"
            >
              <Settings className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        </header>

        {/* Main Scrollable Content */}
        <main className="flex-1 px-4 py-6 pb-28 sm:px-6 lg:px-10 md:py-8 md:pb-12">
          <div className="mx-auto max-w-4xl">
            {/* Apple Large View Title */}
            <div className="mb-6 flex items-end justify-between gap-4">
              <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[var(--apple-text)] sm:text-[30px]">
                {activeNav.label}
              </h1>
              <div className="hidden md:block">
                {activeTab !== "dashboard" && (
                  <button
                    onClick={() => openQuickLog("expense")}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--apple-fill-subtle)] px-3.5 py-1.5 text-xs font-medium text-[var(--apple-text)] transition hover:bg-[var(--apple-fill)] active:scale-[0.98]"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                    <span>Quick Log</span>
                  </button>
                )}
              </div>
            </div>

            {!hydrated ? (
              <div className="py-20 text-center text-sm text-[var(--apple-text-secondary)]">
                Loading workspace...
              </div>
            ) : (
              <>
                {activeTab === "dashboard" && (
                  <DashboardView
                    onNavigate={handleNavigate}
                    onOpenSettings={() => setSettingsOpen(true)}
                    onOpenQuickLog={openQuickLog}
                  />
                )}
                {activeTab === "router" && (
                  <PaydayRouterView onNavigate={handleNavigate} />
                )}
                {activeTab === "ledger" && (
                  <LedgerView onOpenQuickLog={openQuickLog} />
                )}
                {activeTab === "planned" && <PlannedAndInflowsView />}
                {activeTab === "bills" && <BillsAndAutomationView />}
              </>
            )}
          </div>
        </main>
      </div>

      {/* Native iOS-style Translucent Bottom Tab Bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-[var(--apple-divider)] bg-[var(--apple-surface-translucent)] px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-xl backdrop-saturate-180 md:hidden">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`flex min-h-[44px] min-w-[56px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[10px] font-medium transition active:scale-95 ${
                active
                  ? "text-[var(--apple-blue)]"
                  : "text-[var(--apple-text-secondary)]"
              }`}
            >
              <Icon className="h-5 w-5" strokeWidth={active ? 2 : 1.6} />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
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
