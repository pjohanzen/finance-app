"use client";

import React, { useState } from "react";
import { PendingInflows } from "@/components/planned/PendingInflows";
import { PlannedPurchases } from "@/components/planned/PlannedPurchases";
import { WhatIfChecker } from "@/components/planned/WhatIfChecker";
import { Button } from "@/components/ui/Button";
import { InlineAlert } from "@/components/ui/Feedback";
import { SegmentedControl } from "@/components/ui/SegmentedControl";

type Section = "purchases" | "inflows";

export function PlannedAndInflowsView() {
  const [section, setSection] = useState<Section>("purchases");
  // Kept here because an Undo can fail after its sheet or section is gone.
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <SegmentedControl
        layoutId="planned-section"
        label="Section"
        value={section}
        onChange={setSection}
        options={[
          { value: "purchases", label: "Planned Purchases" },
          { value: "inflows", label: "Pending Inflows" },
        ]}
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
      {section === "purchases" ? (
        <>
          <WhatIfChecker />
          <PlannedPurchases onProblem={setProblem} />
        </>
      ) : (
        <PendingInflows onProblem={setProblem} />
      )}
    </div>
  );
}
