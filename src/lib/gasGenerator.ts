import { FinanceState } from "@/types/finance";
import { getUsableAccounts } from "@/lib/accounts";
import { sortRulesByPriority } from "@/lib/allocationEngine";
import { isAnnualBill, isBillPayable } from "@/lib/bills";
import { getAmountPatterns } from "@/lib/emailParser";

const SCRIPT_SUBJECT_TAG = "[Payday Router]";
/** Long enough for a trigger that fails for a day, short enough to leave old mail alone. */
const LOOK_BACK_DAYS = 3;

export interface GasGeneratorOptions {
  emailKeywords: string;
  recipientEmail?: string;
}

/**
 * Dynamically generates a syntactically valid Google Apps Script
 * synced with the user's configured bills, accounts, cutoffs, and allocation rules.
 *
 * computeAllocation_, detectCutoffWave_ and findPayoutCents_ mirror
 * calculateCutoffAllocation, detectCurrentCutoff and parsePayoutFromEmail. The tests
 * run both and compare the results, so change them together.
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

  const usableAccounts = getUsableAccounts(state.accounts);
  const nameById = new Map(usableAccounts.map((a) => [a.id, a.name]));
  const accounts = usableAccounts.map(({ id, name, role }) => ({
    id,
    name,
    role,
  }));

  const cutoffs = state.paySchedule.cutoffs.map((c) => ({
    id: c.id,
    label: c.label,
    dayOfMonth: c.dayOfMonth,
  }));

  const bills = state.bills
    .filter((b) => isBillPayable(b) && !isAnnualBill(b))
    .map((b) => ({
      name: b.name,
      amountCents: b.amountCents,
      cutoffId: b.cutoffId,
      remainingMonths: b.isInstallment ? (b.remainingMonths ?? null) : null,
    }));

  // Already in waterfall order, so the script only has to walk the list.
  const rules = sortRulesByPriority(state.allocationRules)
    .filter((r) => r.enabled && nameById.has(r.targetAccountId))
    .map((r) => ({
      cutoffId: r.cutoffId,
      targetAccountName: nameById.get(r.targetAccountId),
      mode: r.mode,
      amountCents: r.amountCents ?? 0,
      percentage: Math.min(100, Math.max(0, r.percentage ?? 0)),
      staysPut: r.targetAccountId === state.paySchedule.payrollAccountId,
    }));

  // The script's own emails repeat the payout, so they would match again.
  const gmailQuery = `newer_than:${LOOK_BACK_DAYS}d (${
    keywords || '"You received" OR "Amount received"'
  }) -subject:"${SCRIPT_SUBJECT_TAG}"`;

  const configObj = {
    gmailSearchQuery: gmailQuery,
    recipientEmail: recipient,
    currencySymbol: state.settings.currencySymbol || "₱",
    subjectTag: SCRIPT_SUBJECT_TAG,
    lookBackDays: LOOK_BACK_DAYS,
    amountPatterns: getAmountPatterns(state.settings.emailRegexPattern),
    cutoffs,
    accounts,
    bills,
    rules,
  };

  return `/**
 * Payday Finance Router — Auto-Generated Google Apps Script
 * Generated from your current local configuration.
 *
 * Setup:
 * 1. Open https://script.google.com and create a new project.
 * 2. Paste this entire file into Code.gs and save.
 * 3. Add a Time-driven Trigger for checkPayrollAndNotify() (e.g., every 15 or 30 minutes).
 *
 * It looks at mail from the last ${LOOK_BACK_DAYS} days, read or unread, and remembers which payouts
 * it sent a plan for. It never changes your mail.
 */

var FINANCE_CONFIG = ${JSON.stringify(configObj, null, 2)};

function checkPayrollAndNotify() {
  var threads = GmailApp.search(FINANCE_CONFIG.gmailSearchQuery, 0, 50);
  var oldest = Date.now() - FINANCE_CONFIG.lookBackDays * 24 * 60 * 60 * 1000;
  var recipient = FINANCE_CONFIG.recipientEmail || Session.getActiveUser().getEmail();
  var handled = readHandledIds_();

  for (var i = 0; i < threads.length; i++) {
    var messages = threads[i].getMessages();
    for (var j = 0; j < messages.length; j++) {
      var msg = messages[j];
      var subject = msg.getSubject();
      if (msg.getDate().getTime() < oldest) continue;
      if (handled.indexOf(msg.getId()) !== -1) continue;
      // Its own mails and replies repeat an amount that was handled already.
      if (subject.indexOf(FINANCE_CONFIG.subjectTag) !== -1 || /^\\s*re:/i.test(subject)) continue;

      var payoutCents = findPayoutCents_(msg.getPlainBody() || "");
      if (!payoutCents) continue;
      // Remembered before sending, so a failure afterwards cannot send it twice.
      handled.push(msg.getId());
      saveHandledIds_(handled);

      var cutoff = detectCutoffWave_(msg.getDate());
      var plan = computeAllocation_(payoutCents, cutoff ? cutoff.id : "all");
      try {
        MailApp.sendEmail({
          to: recipient,
          subject: FINANCE_CONFIG.subjectTag + " " + formatCurrency_(payoutCents) + " received — Transfer Plan",
          body: buildNotificationBody_(payoutCents, cutoff, plan, msg)
        });
      } catch (err) {
        // Nothing was sent, so the next run tries again.
        handled.pop();
        saveHandledIds_(handled);
        throw err;
      }
      Logger.log("Processed payroll email: " + subject);
    }
  }
}

function readHandledIds_() {
  var saved = PropertiesService.getScriptProperties().getProperty("handledMessageIds");
  return saved ? JSON.parse(saved) : [];
}

// Keeps the newest 300, which stays under the 9 KB limit of one property.
function saveHandledIds_(ids) {
  PropertiesService.getScriptProperties().setProperty("handledMessageIds", JSON.stringify(ids.slice(-300)));
}

// The first pattern that finds an amount wins. Returns 0 when none does.
function findPayoutCents_(body) {
  for (var i = 0; i < FINANCE_CONFIG.amountPatterns.length; i++) {
    var match = body.match(new RegExp(FINANCE_CONFIG.amountPatterns[i], "i"));
    if (!match) continue;
    var number = (match[1] || match[0]).replace(/[^0-9.]/g, "");
    var cents = Math.round(parseFloat(number) * 100);
    if (isFinite(cents) && cents > 0) return cents;
  }
  return 0;
}

// Closest cutoff by calendar distance, looking across month ends. Ties go to the earlier date.
function detectCutoffWave_(date) {
  var today = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  var best = null;
  FINANCE_CONFIG.cutoffs.forEach(function (cutoff) {
    [-1, 0, 1].forEach(function (offset) {
      var lastDay = new Date(date.getFullYear(), date.getMonth() + offset + 1, 0);
      var day = Math.min(cutoff.dayOfMonth, lastDay.getDate());
      var time = Date.UTC(lastDay.getFullYear(), lastDay.getMonth(), day);
      var distance = Math.abs(time - today);
      if (!best || distance < best.distance || (distance === best.distance && time < best.time)) {
        best = { cutoff: cutoff, distance: distance, time: time };
      }
    });
  });
  return best ? best.cutoff : null;
}

function percentOf_(cents, percentage) {
  return Math.round((cents * Math.round(percentage * 100)) / 10000);
}

// Waterfall: each rule takes its share before the next one sees any money.
function computeAllocation_(payoutCents, cutoffId) {
  var dueBills = FINANCE_CONFIG.bills.filter(function (b) {
    return b.cutoffId === cutoffId;
  });
  var totalBillsCents = dueBills.reduce(function (sum, b) {
    return sum + b.amountCents;
  }, 0);
  var rules = FINANCE_CONFIG.rules.filter(function (r) {
    return r.cutoffId === "all" || r.cutoffId === cutoffId;
  });
  var remainderRules = rules.filter(function (r) {
    return r.mode === "remainder";
  });

  var remaining = payoutCents;
  var billsFunded = 0;
  var sharedBase = null;
  var transfers = [];

  rules.forEach(function (r) {
    if (r.mode === "remainder") return;
    if (r.mode !== "percent_of_remaining") sharedBase = null;
    var requested = 0;
    if (r.mode === "bills_sum") {
      requested = totalBillsCents - billsFunded;
    } else if (r.mode === "fixed") {
      requested = r.amountCents;
    } else if (r.mode === "percent_of_net") {
      requested = percentOf_(payoutCents, r.percentage);
    } else {
      if (sharedBase === null) sharedBase = remaining;
      requested = percentOf_(sharedBase, r.percentage);
    }
    var allocated = Math.min(requested, remaining);
    remaining -= allocated;
    if (r.mode === "bills_sum") billsFunded += allocated;
    transfers.push({ name: r.targetAccountName, cents: allocated, mode: r.mode, staysPut: r.staysPut });
  });

  var share = Math.floor(remaining / Math.max(1, remainderRules.length));
  var oddCents = remaining - share * remainderRules.length;
  remainderRules.forEach(function (r) {
    var allocated = share + (oddCents > 0 ? 1 : 0);
    if (oddCents > 0) oddCents--;
    remaining -= allocated;
    transfers.push({ name: r.targetAccountName, cents: allocated, mode: r.mode, staysPut: r.staysPut });
  });

  return {
    dueBills: dueBills,
    totalBillsCents: totalBillsCents,
    unfundedBillsCents: totalBillsCents - billsFunded,
    transfers: transfers,
    unallocatedCents: remaining
  };
}

function buildNotificationBody_(payoutCents, cutoff, plan, msg) {
  var lines = [];
  lines.push("Payroll detected from email: " + msg.getSubject());
  lines.push("Received: " + msg.getDate().toDateString());
  lines.push("Net Payout: " + formatCurrency_(payoutCents));
  lines.push("Cutoff Wave: " + (cutoff ? cutoff.label + " (Day " + cutoff.dayOfMonth + ")" : "Default"));
  lines.push("");
  lines.push("=== RECOMMENDED TRANSFERS ===");
  for (var i = 0; i < plan.transfers.length; i++) {
    var t = plan.transfers[i];
    lines.push("- " + t.name + ": " + formatCurrency_(t.cents) +
      (t.staysPut ? " (already there, your pay lands in it)" : " (" + t.mode + ")"));
  }
  if (plan.unallocatedCents > 0) {
    lines.push("- Unallocated (stays in Payroll Source): " + formatCurrency_(plan.unallocatedCents));
  }
  lines.push("");
  lines.push("=== DUE BILLS (" + plan.dueBills.length + ") ===");
  if (plan.unfundedBillsCents > 0) {
    lines.push("! This payout leaves " + formatCurrency_(plan.unfundedBillsCents) + " of bills unfunded.");
  }
  for (var j = 0; j < plan.dueBills.length; j++) {
    var b = plan.dueBills[j];
    var suffix = b.remainingMonths !== null ? " [" + b.remainingMonths + " mo left]" : "";
    lines.push("- " + b.name + ": " + formatCurrency_(b.amountCents) + suffix);
  }
  return lines.join("\\n");
}

function formatCurrency_(cents) {
  return FINANCE_CONFIG.currencySymbol + (cents / 100).toFixed(2).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ",");
}
`;
}
