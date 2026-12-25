import { describe, expect, it } from "vitest";
import { calculateCutoffAllocation } from "@/lib/allocationEngine";
import { generateGoogleAppsScript } from "@/lib/gasGenerator";
import { detectCurrentCutoff } from "@/lib/paySchedule";
import { AllocationRuleMode, FinanceState } from "@/types/finance";
import { scriptMailbox, seededRandom, threeBankState } from "./helpers";

interface ScriptApi {
  computeAllocation_: (
    cents: number,
    cutoffId: string
  ) => {
    transfers: Array<{ name: string; cents: number }>;
    unallocatedCents: number;
    unfundedBillsCents: number;
  };
  detectCutoffWave_: (date: Date) => { id: string } | null;
}

function load(state: FinanceState) {
  return new Function(
    `${generateGoogleAppsScript(state)}
    return { computeAllocation_, detectCutoffWave_ };`
  )() as ScriptApi;
}

describe("generated script matches the app", () => {
  it("splits payouts identically across 300 random setups", () => {
    const base = threeBankState().state;
    const targets = base.accounts.filter((a) => !a.isGroup);
    const modes: AllocationRuleMode[] = [
      "bills_sum",
      "fixed",
      "percent_of_net",
      "percent_of_remaining",
      "remainder",
    ];
    for (let seed = 1; seed <= 300; seed += 1) {
      const random = seededRandom(seed);
      const int = (max: number) => Math.floor(random() * max);
      const state: FinanceState = {
        ...base,
        bills: Array.from({ length: int(6) }, (_, i) => ({
          id: `b${i}`,
          name: `Bill ${i}`,
          amountCents: 1 + int(900_000),
          cutoffId: base.paySchedule.cutoffs[int(2)].id,
          frequency: random() > 0.8 ? "annual" : "monthly",
          isInstallment: random() > 0.5,
          remainingMonths: int(3),
          active: random() > 0.2,
        })),
        allocationRules: Array.from({ length: 1 + int(8) }, (_, i) => ({
          id: `r${i}`,
          cutoffId: ["all", ...base.paySchedule.cutoffs.map((c) => c.id)][int(3)],
          targetAccountId: targets[int(targets.length)].id,
          mode: modes[int(modes.length)],
          amountCents: int(5_000_000),
          percentage: int(10_001) / 100,
          enabled: random() > 0.1,
          priority: 1 + int(5),
        })),
      };
      const payoutCents = 1 + int(20_000_000);
      const cutoffId = base.paySchedule.cutoffs[int(2)].id;
      const plan = calculateCutoffAllocation({
        payoutCents,
        cutoffId,
        bills: state.bills,
        rules: state.allocationRules,
        accounts: state.accounts,
      });
      const script = load(state).computeAllocation_(payoutCents, cutoffId);
      expect(
        script.transfers.map((t) => [t.name, t.cents]),
        `seed ${seed}`
      ).toEqual(plan.lines.map((l) => [l.targetAccountName, l.allocatedCents]));
      expect(script.unallocatedCents).toBe(plan.unallocatedCents);
      expect(script.unfundedBillsCents).toBe(plan.unfundedBillsCents);
    }
  });

  it("picks the same cutoff on every day of 2027 and leap year 2028", () => {
    const state = threeBankState().state;
    const { detectCutoffWave_ } = load(state);
    const mismatches: string[] = [];
    for (let day = 0; day < 731; day += 1) {
      const date = new Date(2027, 0, 1 + day, 9, 30);
      const expected = detectCurrentCutoff(state.paySchedule, date)?.id;
      if (detectCutoffWave_(date)?.id !== expected) {
        mismatches.push(date.toDateString());
      }
    }
    expect(mismatches).toEqual([]);
  });

  it("reads an email and sends one plan, however often it runs", () => {
    const { state } = threeBankState();
    const { run, sent } = scriptMailbox(generateGoogleAppsScript(state));
    const email = {
      body: "You received 25,403.86 PHP",
      date: new Date(2027, 0, 2),
    };
    run(email);
    run(email);
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("owner@example.com");
    expect(sent[0].subject).toContain("₱25,403.86");
    expect(sent[0].body).toContain("1st Cutoff");
    expect(sent[0].body).toContain("Received: Sat Jan 02 2027");
    expect(sent[0].body).toContain("- Emergency Fund: ₱3,000.00");
  });

  it("finds mail that was already opened, and leaves the mailbox unchanged", () => {
    const script = generateGoogleAppsScript(threeBankState().state);
    expect(script).toContain("newer_than:3d");
    expect(script).not.toMatch(/is:unread|isUnread|markRead/);
  });

  it("skips old mail and replies", () => {
    const { run } = scriptMailbox(generateGoogleAppsScript(threeBankState().state));
    const body = "You received PHP 25,000.00";
    const fourDaysAgo = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000);
    expect(run({ body, date: fourDaysAgo })).toEqual([]);
    expect(run({ body, subject: "Re: Payslip" })).toEqual([]);
    expect(run({ body, subject: "RE: Payslip" })).toEqual([]);
    expect(run({ body, subject: "Payslip re: December" })).toHaveLength(1);
  });

  it("tries again when sending failed", () => {
    const { run, failNext, sent } = scriptMailbox(
      generateGoogleAppsScript(threeBankState().state)
    );
    const email = { body: "You received PHP 25,000.00" };
    failNext();
    expect(() => run(email)).toThrow(/too many/);
    expect(sent).toEqual([]);
    expect(run(email)).toHaveLength(1);
  });

  it("reaches a payout behind many mails without an amount", () => {
    const { run } = scriptMailbox(generateGoogleAppsScript(threeBankState().state));
    const noise = Array.from({ length: 20 }, (_, i) => ({
      id: `noise-${i}`,
      body: "You received a new message",
    }));
    const payout = { id: "payout", body: "You received PHP 25,000.00" };
    expect(run(...noise, payout)).toHaveLength(1);
  });

  it("stays under the property size limit after hundreds of payouts", () => {
    const { run } = scriptMailbox(generateGoogleAppsScript(threeBankState().state));
    for (let i = 0; i < 400; i += 1) {
      run({ id: `18f0c0de${String(i).padStart(8, "0")}`, body: "You received PHP 25,000.00" });
    }
    const last = { id: "18f0c0de00000399", body: "You received PHP 25,000.00" };
    expect(run(last)).toHaveLength(400);
  });
});
