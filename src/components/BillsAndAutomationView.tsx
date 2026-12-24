"use client";

import React, { useState } from "react";
import { BillList } from "@/components/bills/BillList";
import { PayPlan } from "@/components/bills/PayPlan";
import { EmailScript } from "@/components/bills/EmailScript";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useFinance } from "@/context/FinanceContext";

type Section = "bills" | "plan" | "script";

export function BillsAndAutomationView() {
  const hasCutoffs = useFinance().state.paySchedule.cutoffs.length > 0;
  // Bills need a cutoff to belong to, so a new setup starts with the pay dates.
  const [section, setSection] = useState<Section>(hasCutoffs ? "bills" : "plan");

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
      />
      {section === "bills" && (
        <BillList onSetPayDates={() => setSection("plan")} />
      )}
      {section === "plan" && <PayPlan />}
      {section === "script" && <EmailScript />}
    </div>
  );
}
