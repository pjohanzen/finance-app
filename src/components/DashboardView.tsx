"use client";

import React, { useState } from "react";
import { ArrowLeftRight, Minus, Plus } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { Account } from "@/types/finance";
import { AccountModal } from "@/components/AccountModal";
import { OnboardingGuide } from "@/components/OnboardingGuide";
import { QuickLogMode } from "@/components/QuickLogSheet";
import { AccountAlerts } from "@/components/dashboard/AccountAlerts";
import { AccountGroups } from "@/components/dashboard/AccountGroups";
import { CashCard } from "@/components/dashboard/CashCard";
import { NextPayday } from "@/components/dashboard/NextPayday";
import { PaceCard } from "@/components/dashboard/PaceCard";
import { RecentActivity } from "@/components/dashboard/RecentActivity";
import { Button } from "@/components/ui/Button";

interface DashboardViewProps {
  onNavigate: (tab: string) => void;
  onOpenSettings: () => void;
  onOpenQuickLog: (mode?: QuickLogMode) => void;
}

export function DashboardView({
  onNavigate,
  onOpenSettings,
  onOpenQuickLog,
}: DashboardViewProps) {
  const { state, usableAccounts } = useFinance();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);

  const openSheet = (account: Account | null) => {
    setEditing(account);
    setSheetOpen(true);
  };
  const sheet = (
    <AccountModal
      open={sheetOpen}
      editingAccount={editing}
      onClose={() => setSheetOpen(false)}
    />
  );

  if (state.accounts.length === 0) {
    return (
      <>
        <OnboardingGuide
          onAddAccount={() => openSheet(null)}
          onOpenImport={onOpenSettings}
        />
        {sheet}
      </>
    );
  }

  const icon = { className: "h-4 w-4", strokeWidth: 1.75 };
  return (
    <div className="space-y-6">
      <AccountAlerts />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <CashCard onOpenPending={() => onNavigate("planned")} />
        <PaceCard
          onSetSchedule={() => onNavigate("bills")}
          onAddAccount={() => openSheet(null)}
        />
      </div>

      {usableAccounts.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          <Button
            variant="secondary"
            size="sm"
            className="!px-2"
            icon={<Minus {...icon} />}
            onClick={() => onOpenQuickLog("expense")}
          >
            Expense
          </Button>
          <Button
            variant="secondary"
            size="sm"
            className="!px-2"
            icon={<Plus {...icon} />}
            onClick={() => onOpenQuickLog("income")}
          >
            Income
          </Button>
          <Button
            variant="secondary"
            size="sm"
            className="!px-2"
            icon={<ArrowLeftRight {...icon} />}
            onClick={() => onOpenQuickLog("transfer")}
          >
            Transfer
          </Button>
        </div>
      )}

      <NextPayday onOpenRouter={() => onNavigate("router")} />
      <AccountGroups onAdd={() => openSheet(null)} onEdit={openSheet} />
      <RecentActivity onOpenLedger={() => onNavigate("ledger")} />
      {sheet}
    </div>
  );
}
