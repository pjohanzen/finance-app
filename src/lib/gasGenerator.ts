import { FinanceState } from "@/types/finance";

export interface GasGeneratorOptions {
  emailKeywords: string;
  recipientEmail?: string;
}

/**
 * Dynamically generates a syntactically valid Google Apps Script
 * synced with the user's configured bills, accounts, cutoffs, and allocation rules.
 */
export function generateGoogleAppsScript(
  state: FinanceState,
  options?: GasGeneratorOptions
): string {
  const keywords = (
    options?.emailKeywords ?? state.settings.gasEmailKeywords ?? ""
  ).trim();
  const recipient = (
    options?.recipientEmail ?? state.settings.gasRecipientEmail ?? ""
  ).trim();

  const activeAccounts = state.accounts
    .filter((a) => !a.archived)
    .map((a) => ({
      id: a.id,
      name: a.name,
      role: a.role,
    }));

  const cutoffs = state.paySchedule.cutoffs.map((c) => ({
    id: c.id,
    label: c.label,
    dayOfMonth: c.dayOfMonth,
  }));

  const activeBills = state.bills
    .filter((b) => b.active)
    .map((b) => ({
      name: b.name,
      amount: Number((b.amountCents / 100).toFixed(2)),
      cutoffId: b.cutoffId,
      remainingMonths: b.isInstallment ? (b.remainingMonths ?? null) : null,
    }));

  const activeRules = state.allocationRules
    .filter((r) => r.enabled)
    .map((r) => {
      const target = state.accounts.find((a) => a.id === r.targetAccountId);
      return {
        cutoffId: r.cutoffId,
        targetAccountId: r.targetAccountId,
        targetAccountName: target ? target.name : r.targetAccountId,
        mode: r.mode,
        amount:
          r.amountCents !== undefined
            ? Number((r.amountCents / 100).toFixed(2))
            : null,
        percentage: r.percentage ?? null,
      };
    });

  const gmailQuery = keywords
    ? `is:unread (${keywords})`
    : `is:unread ("You received" OR "Amount received")`;

  const configObj = {
    gmailSearchQuery: gmailQuery,
    recipientEmail: recipient || "Session.getActiveUser().getEmail()",
    useActiveUserEmail: !recipient,
    currencySymbol: state.settings.currencySymbol || "₱",
    amountRegex: state.settings.emailRegexPattern,
    delayBufferDays: state.paySchedule.delayBufferDays,
    cutoffs,
    accounts: activeAccounts,
    bills: activeBills,
    rules: activeRules,
  };

  return `/**
 * Payday Finance Router — Auto-Generated Google Apps Script
 * Generated from your current local configuration.
 *
 * Setup:
 * 1. Open https://script.google.com and create a new project.
 * 2. Paste this entire file into Code.gs and save.
 * 3. Add a Time-driven Trigger for checkPayrollAndNotify() (e.g., every 15 or 30 minutes).
 */

var FINANCE_CONFIG = ${JSON.stringify(configObj, null, 2)};

function checkPayrollAndNotify() {
  var threads = GmailApp.search(FINANCE_CONFIG.gmailSearchQuery, 0, 10);
  if (!threads || threads.length === 0) {
    Logger.log("No matching unread payroll emails found.");
    return;
  }

  var regex = new RegExp(FINANCE_CONFIG.amountRegex, "i");
  var recipient = FINANCE_CONFIG.useActiveUserEmail
    ? Session.getActiveUser().getEmail()
    : FINANCE_CONFIG.recipientEmail;

  for (var i = 0; i < threads.length; i++) {
    var messages = threads[i].getMessages();
    for (var j = 0; j < messages.length; j++) {
      var msg = messages[j];
      if (!msg.isUnread()) continue;

      var body = msg.getPlainBody() || "";
      var match = body.match(regex);
      if (!match) continue;

      var rawNum = (match[1] || match[0]).replace(/[^0-9.]/g, "");
      var payoutAmount = parseFloat(rawNum);
      if (!isFinite(payoutAmount) || payoutAmount <= 0) continue;

      var cutoff = detectCutoffWave_(new Date());
      var plan = computeAllocation_(payoutAmount, cutoff ? cutoff.id : "all");
      var summary = buildNotificationBody_(payoutAmount, cutoff, plan, msg.getSubject());

      MailApp.sendEmail({
        to: recipient,
        subject: "[Payday Router] " + formatCurrency_(payoutAmount) + " received — Transfer Plan",
        body: summary
      });

      msg.markRead();
      Logger.log("Processed payroll email: " + msg.getSubject());
    }
  }
}

function detectCutoffWave_(date) {
  var cutoffs = FINANCE_CONFIG.cutoffs || [];
  if (cutoffs.length === 0) return null;
  var day = date.getDate();
  var best = cutoffs[0];
  var bestDist = 99;
  for (var i = 0; i < cutoffs.length; i++) {
    var dist = Math.abs(day - cutoffs[i].dayOfMonth);
    if (dist < bestDist) {
      bestDist = dist;
      best = cutoffs[i];
    }
  }
  return best;
}

function computeAllocation_(payoutAmount, cutoffId) {
  var payoutCents = Math.round(payoutAmount * 100);
  var dueBills = (FINANCE_CONFIG.bills || []).filter(function (b) {
    return b.cutoffId === cutoffId;
  });
  var totalBillsCents = dueBills.reduce(function (sum, b) {
    return sum + Math.round(b.amount * 100);
  }, 0);

  var rules = (FINANCE_CONFIG.rules || []).filter(function (r) {
    return r.cutoffId === "all" || r.cutoffId === cutoffId;
  });

  var remaining = payoutCents;
  var transfers = [];
  var remainderRules = [];

  for (var i = 0; i < rules.length; i++) {
    var r = rules[i];
    if (r.mode === "remainder") {
      remainderRules.push(r);
      continue;
    }
    var req = 0;
    if (r.mode === "bills_sum") req = totalBillsCents;
    else if (r.mode === "fixed") req = Math.round((r.amount || 0) * 100);
    else if (r.mode === "percent_of_net") req = Math.round((payoutCents * (r.percentage || 0)) / 100);
    else if (r.mode === "percent_of_remaining") req = Math.round((remaining * (r.percentage || 0)) / 100);

    var alloc = Math.min(req, remaining);
    remaining -= alloc;
    transfers.push({ name: r.targetAccountName, cents: alloc, mode: r.mode });
  }

  if (remainderRules.length > 0) {
    var share = Math.floor(remaining / remainderRules.length);
    var extra = remaining - share * remainderRules.length;
    for (var k = 0; k < remainderRules.length; k++) {
      var bonus = extra > 0 ? 1 : 0;
      if (extra > 0) extra--;
      var amt = share + bonus;
      remaining -= amt;
      transfers.push({ name: remainderRules[k].targetAccountName, cents: amt, mode: "remainder" });
    }
  }

  return {
    dueBills: dueBills,
    totalBillsCents: totalBillsCents,
    transfers: transfers,
    unallocatedCents: remaining
  };
}

function buildNotificationBody_(payoutAmount, cutoff, plan, subject) {
  var lines = [];
  lines.push("Payroll detected from email: " + subject);
  lines.push("Net Payout: " + formatCurrency_(payoutAmount));
  lines.push("Cutoff Wave: " + (cutoff ? cutoff.label + " (Day " + cutoff.dayOfMonth + ")" : "Default"));
  lines.push("");
  lines.push("=== RECOMMENDED TRANSFERS ===");
  for (var i = 0; i < plan.transfers.length; i++) {
    var t = plan.transfers[i];
    lines.push("- " + t.name + ": " + formatCurrency_(t.cents / 100) + " (" + t.mode + ")");
  }
  if (plan.unallocatedCents > 0) {
    lines.push("- Unallocated (stays in Payroll Source): " + formatCurrency_(plan.unallocatedCents / 100));
  }
  lines.push("");
  lines.push("=== DUE BILLS (" + plan.dueBills.length + ") ===");
  for (var j = 0; j < plan.dueBills.length; j++) {
    var b = plan.dueBills[j];
    var suffix = b.remainingMonths !== null ? " [" + b.remainingMonths + " mo left]" : "";
    lines.push("- " + b.name + ": " + formatCurrency_(b.amount) + suffix);
  }
  return lines.join("\\n");
}

function formatCurrency_(amount) {
  return FINANCE_CONFIG.currencySymbol + Number(amount).toFixed(2).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ",");
}
`;
}
