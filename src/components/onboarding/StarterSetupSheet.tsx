"use client";

import React, { useState } from "react";
import { useFinance } from "@/context/FinanceContext";
import { parseAmountToCents } from "@/lib/currency";
import {
  STARTER_BANKS,
  StarterInput,
  StarterStashKey,
} from "@/lib/starterTemplate";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";
import { MoneyField, SelectField, TextField } from "@/components/ui/Field";
import { SheetModal } from "@/components/ui/SheetModal";
import { useFieldErrors } from "@/components/ui/useFieldErrors";

const STEPS = [
  { key: "emergency", label: "Emergency Fund" },
  { key: "tuition", label: "Tuition" },
  { key: "daily", label: "Daily Expenses" },
] as const;

const SEPARATE = "separate";

export function StarterSetupSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <SheetModal
      open={open}
      onClose={onClose}
      title="3-bank layout"
      subtitle="Leave anything blank to start at zero"
      maxWidthClass="sm:max-w-xl"
    >
      <StarterSetupForm onClose={onClose} />
    </SheetModal>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-sm font-semibold text-[var(--apple-text)]">
      {children}
    </h3>
  );
}

function StarterSetupForm({ onClose }: { onClose: () => void }) {
  const { applyStarterTemplate } = useFinance();
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [landing, setLanding] = useState("");
  const [landingName, setLandingName] = useState("");
  const { errors, setErrors, clearError } = useFieldErrors();
  const [formError, setFormError] = useState<string | null>(null);

  const amountField = (key: string, label: string, hint?: string) => (
    <MoneyField
      key={key}
      label={label}
      hint={hint}
      error={errors[key]}
      value={amounts[key] ?? ""}
      onChange={(e) => {
        setAmounts((prev) => ({ ...prev, [key]: e.target.value }));
        clearError(key);
      }}
    />
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const found: Record<string, string> = {};
    const read = (key: string) => {
      const text = (amounts[key] ?? "").trim();
      if (!text) return 0;
      const cents = parseAmountToCents(text);
      if (cents === null || cents < 0) {
        found[key] = "Enter an amount, or leave it blank.";
        return 0;
      }
      return cents;
    };

    const input: StarterInput = {
      balances: Object.fromEntries(
        STARTER_BANKS.flatMap((b) => b.stashes).map((s) => [
          s.key,
          read(`balance:${s.key}`),
        ])
      ),
      emergencyFloorCents: read("floor"),
      emergencyPerPayoutCents: read("payout:emergency"),
      tuitionPerPayoutCents: read("payout:tuition"),
      dailyPerPayoutCents: read("payout:daily"),
      payrollLanding:
        landing === SEPARATE
          ? {
              kind: "separate",
              name: landingName.trim(),
              balanceCents: read("balance:landing"),
            }
          : { kind: "stash", key: landing as StarterStashKey },
    };
    if (!landing) found.landing = "Choose where your pay arrives.";
    if (landing === SEPARATE && !landingName.trim()) {
      found.landingName = "Enter a name.";
    }
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setFormError("Some fields need another look.");
      return;
    }

    const result = applyStarterTemplate(input);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      <section className="space-y-3">
        <SectionTitle>Balances today</SectionTitle>
        {STARTER_BANKS.map((bank) => (
          <fieldset key={bank.name}>
            <legend className="mb-1.5 text-xs font-medium text-[var(--apple-text-secondary)]">
              {bank.name}
            </legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {bank.stashes.map((s) => amountField(`balance:${s.key}`, s.name))}
              {bank.stashes.some((s) => s.key === "emergency") &&
                amountField(
                  "floor",
                  "Emergency Fund floor",
                  "You get a warning when the fund drops below this."
                )}
            </div>
          </fieldset>
        ))}
      </section>

      <section className="space-y-3">
        <SectionTitle>Where does your pay arrive?</SectionTitle>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SelectField
            label="Account"
            value={landing}
            error={errors.landing}
            onChange={(e) => {
              setLanding(e.target.value);
              clearError("landing");
            }}
          >
            <option value="">Choose one</option>
            {STARTER_BANKS.flatMap((bank) =>
              bank.stashes.map((s) => (
                <option key={s.key} value={s.key}>
                  {bank.name} · {s.name}
                </option>
              ))
            )}
            <option value={SEPARATE}>A separate payroll account</option>
          </SelectField>
          {landing === SEPARATE && (
            <>
              <TextField
                label="Account name"
                value={landingName}
                error={errors.landingName}
                onChange={(e) => {
                  setLandingName(e.target.value);
                  clearError("landingName");
                }}
              />
              {amountField("balance:landing", "Balance today")}
            </>
          )}
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <SectionTitle>Each payday, set aside</SectionTitle>
          <p className="mt-0.5 text-xs text-[var(--apple-text-secondary)]">
            Filled in this order: Emergency Fund, Tuition, that cutoff&apos;s
            bills, Daily Expenses. Whatever is left goes to Travel / Luho Etc.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {STEPS.map((s) => amountField(`payout:${s.key}`, s.label))}
        </div>
      </section>

      {formError && <InlineAlert tone="error">{formError}</InlineAlert>}

      <div className="flex justify-end gap-2">
        <Button variant="plain" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit">Create Accounts</Button>
      </div>
    </form>
  );
}
