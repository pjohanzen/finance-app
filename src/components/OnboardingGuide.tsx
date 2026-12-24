"use client";

import React, { useState } from "react";
import { ChevronRight } from "lucide-react";
import { StarterSetupSheet } from "@/components/onboarding/StarterSetupSheet";
import { GroupedList, GroupedRow } from "@/components/ui/GroupedList";

interface OnboardingGuideProps {
  onAddAccount: () => void;
  onOpenImport: () => void;
}

/** First screen of an empty workspace. */
export function OnboardingGuide({
  onAddAccount,
  onOpenImport,
}: OnboardingGuideProps) {
  const [starterOpen, setStarterOpen] = useState(false);

  const choices = [
    {
      title: "Use the 3-bank layout",
      description:
        "MariBank for savings, GoTyme for goals and bills, UnionBank for daily spending. Comes with the 1st and 16th cutoffs and pay-yourself-first rules.",
      onClick: () => setStarterOpen(true),
    },
    {
      title: "Build your own",
      description: "Add accounts one by one, then set cutoffs, rules, and bills.",
      onClick: onAddAccount,
    },
    {
      title: "Restore a backup",
      description: "Continue from a file you exported earlier.",
      onClick: onOpenImport,
    },
  ];

  return (
    <div className="max-w-xl">
      <p className="mb-5 text-sm text-[var(--apple-text-secondary)]">
        Nothing is filled in for you. Choose how to start; you can change
        everything later.
      </p>
      <GroupedList footer="Everything you enter stays in this browser. Export a backup from Settings now and then.">
        {choices.map((choice) => (
          <GroupedRow key={choice.title} onClick={choice.onClick}>
            <span className="min-w-0 py-1">
              <span className="block text-[15px] font-medium text-[var(--apple-text)]">
                {choice.title}
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-[var(--apple-text-secondary)]">
                {choice.description}
              </span>
            </span>
            <ChevronRight
              className="h-4 w-4 shrink-0 text-[var(--apple-text-secondary)]"
              strokeWidth={2}
              aria-hidden
            />
          </GroupedRow>
        ))}
      </GroupedList>

      <StarterSetupSheet
        open={starterOpen}
        onClose={() => setStarterOpen(false)}
      />
    </div>
  );
}
