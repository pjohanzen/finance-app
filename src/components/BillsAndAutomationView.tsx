"use client";

import React, { useState } from "react";
import { BillList } from "@/components/bills/BillList";
import { PayPlan } from "@/components/bills/PayPlan";
import { EmailScript } from "@/components/bills/EmailScript";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useFinance } from "@/context/FinanceContext";

type Section = "bills" | "plan" | "script";

export function BillsAndAutomationView() {
  const hasCutoffs = useFinance().state.paySchedule.cutoffs.length > 0;
  // Bills need a cutoff to belong to, so a new setup starts with the pay dates.
  const [section, setSection] = useState<Section>(hasCutoffs ? "bills" : "plan");
  // Kept here because an Undo or background toggle can fail after a sheet closes.
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <SegmentedControl
        layoutId="bills-section"
        label="Section"
        value={section}
        onChange={setSection}
        options={[
          { value: "bills", label: "Bills" },
          { value: "plan", label: "Pay Dates & Rules" },
          { value: "script", label: "Email Script" },
        ]}
        className="max-w-full"
      />
      {problem && (
        <InlineAlert
          tone="error"
          action={
            <Button size="sm" variant="plain" onClick={() => setProblem(null)}>
              Dismiss
            </Button>
          }
        >
          {problem}
        </InlineAlert>
      )}
      {section === "bills" && (
        <BillList
          onSetPayDates={() => setSection("plan")}
          onProblem={setProblem}
        />
      )}
      {section === "plan" && <PayPlan onProblem={setProblem} />}
      {section === "script" && <EmailScript />}
    </div>
  );
}
