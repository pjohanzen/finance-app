"use client";

import React, { useId } from "react";
import { useFinance } from "@/context/FinanceContext";
import { getAccountLabel } from "@/lib/accounts";

const CONTROL =
  "min-h-[44px] w-full rounded-xl border bg-[var(--apple-surface)] px-3 text-sm text-[var(--apple-text)] focus:border-[var(--apple-blue)] sm:min-h-[40px]";

interface FieldProps {
  label: string;
  hint?: React.ReactNode;
  error?: string | null;
  className?: string;
}

function controlClass(error?: string | null, extra = "") {
  return `${CONTROL} ${
    error ? "border-[var(--apple-red)]" : "border-[var(--apple-divider)]"
  } ${extra}`;
}

function FieldFrame({
  id,
  label,
  hint,
  error,
  className = "",
  children,
}: FieldProps & { id: string; children: React.ReactNode }) {
  return (
    <div className={className}>
      <label
        htmlFor={id}
        className="mb-1 block text-xs text-[var(--apple-text-secondary)]"
      >
        {label}
      </label>
      {children}
      {error ? (
        <p
          id={`${id}-note`}
          role="alert"
          className="mt-1 text-xs font-medium text-[var(--apple-red-text)]"
        >
          {error}
        </p>
      ) : (
        hint && (
          <p
            id={`${id}-note`}
            className="mt-1 text-xs text-[var(--apple-text-secondary)]"
          >
            {hint}
          </p>
        )
      )}
    </div>
  );
}

type InputProps = FieldProps &
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "className"> & {
    ref?: React.Ref<HTMLInputElement>;
  };

export function TextField({ label, hint, error, className, ...rest }: InputProps) {
  const id = useId();
  return (
    <FieldFrame {...{ id, label, hint, error, className }}>
      <input
        id={id}
        type="text"
        aria-invalid={Boolean(error)}
        aria-describedby={hint || error ? `${id}-note` : undefined}
        className={controlClass(error)}
        {...rest}
      />
    </FieldFrame>
  );
}

export function DateField(props: InputProps) {
  return <TextField type="date" {...props} />;
}

/**
 * Amount entry as text, so commas and pasted "₱1,234.50" work. Read the value
 * with parseAmountToCents. The label gets the currency symbol added.
 */
export function MoneyField({ label, hint, error, className, ...rest }: InputProps) {
  const id = useId();
  const { currencySymbol } = useFinance().state.settings;
  return (
    <FieldFrame
      {...{ id, hint, error, className }}
      label={`${label} (${currencySymbol})`}
    >
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder="0.00"
        aria-invalid={Boolean(error)}
        aria-describedby={hint || error ? `${id}-note` : undefined}
        className={controlClass(error, "font-medium tabular-nums")}
        {...rest}
      />
    </FieldFrame>
  );
}

type SelectProps = FieldProps &
  Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "className">;

export function SelectField({
  label,
  hint,
  error,
  className,
  children,
  ...rest
}: SelectProps) {
  const id = useId();
  return (
    <FieldFrame {...{ id, label, hint, error, className }}>
      <select
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={hint || error ? `${id}-note` : undefined}
        className={controlClass(error)}
        {...rest}
      >
        {children}
      </select>
    </FieldFrame>
  );
}

/** Picks an account that can hold money, labelled "Bank · Stash". */
export function AccountField({
  allowExternal = false,
  excludeId,
  placeholder,
  ...rest
}: Omit<SelectProps, "children"> & {
  allowExternal?: boolean;
  /** Leaves one account out, such as the one being edited. */
  excludeId?: string;
  /** Shown as an empty first option. Leave out when a choice is always set. */
  placeholder?: string;
}) {
  const { usableAccounts, state } = useFinance();
  return (
    <SelectField {...rest}>
      {placeholder && <option value="">{placeholder}</option>}
      {usableAccounts
        .filter((account) => account.id !== excludeId)
        .map((account) => (
          <option key={account.id} value={account.id}>
            {getAccountLabel(account, state.accounts)}
          </option>
        ))}
      {allowExternal && <option value="external">External / Credit</option>}
    </SelectField>
  );
}
