import { AccountRole } from "@/types/finance";

export type ProposedActionType =
  | "LOG_EXPENSE"
  | "LOG_TRANSFER"
  | "ADD_PLANNED_PURCHASE"
  | "ADD_PENDING_INFLOW";

export interface LogExpenseProposal {
  id: string;
  type: "LOG_EXPENSE";
  amountCents: number;
  accountId: string;
  accountName: string;
  category: string;
  note: string;
  date: string;
}

export interface LogTransferProposal {
  id: string;
  type: "LOG_TRANSFER";
  amountCents: number;
  fromAccountId: string; // account ID or "external"
  fromAccountName: string;
  toAccountId: string;
  toAccountName: string;
  note: string;
  date: string;
}

export interface AddPlannedPurchaseProposal {
  id: string;
  type: "ADD_PLANNED_PURCHASE";
  name: string;
  amountCents: number;
  status: "PLANNED" | "WAITING";
  note: string;
}

export interface AddPendingInflowProposal {
  id: string;
  type: "ADD_PENDING_INFLOW";
  source: string;
  amountCents: number;
  expectedDate?: string;
  note: string;
}

export type ProposedAction =
  | LogExpenseProposal
  | LogTransferProposal
  | AddPlannedPurchaseProposal
  | AddPendingInflowProposal;

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface FinanceContextSnapshot {
  todayDate: string;
  currencySymbol: string;
  locale: string;
  activeSpendableCashCents: number;
  protectedReservesCents: number;
  /** Daily and wants money above any floor: the only pool a purchase may use. */
  unlockedSpendableCents: number;
  dailySpendingPace: {
    hasSchedule: boolean;
    dailyBalanceCents: number;
    dailyPaceCents: number;
    effectiveDays: number;
    nextCutoffLabel: string | null;
    delayBufferDays: number;
    minDailyPaceCents: number;
  };
  accounts: Array<{
    id: string;
    name: string;
    role: AccountRole;
    balanceCents: number;
    isProtected: boolean;
    floorCents?: number;
    temporaryHoldNote?: string;
  }>;
  bills: Array<{
    id: string;
    name: string;
    amountCents: number;
    cutoffLabel: string;
    remainingMonths?: number | null;
  }>;
  plannedPurchases: Array<{
    id: string;
    name: string;
    amountCents: number;
    status: string;
  }>;
  pendingInflowsWaitingOnExternalParty: {
    excludedFromSpendableCash: true;
    totalPendingCents: number;
    items: Array<{
      id: string;
      source: string;
      amountCents: number;
      status: string;
      expectedDate?: string;
      note?: string;
    }>;
  };
}

export interface AIRequestPayload {
  messages: ChatTurn[];
  snapshot: FinanceContextSnapshot;
}

export interface AIAssistantResponse {
  reply: string;
  proposedActions: ProposedAction[];
}

/**
 * Decoupled AI provider interface so future Play Store options
 * (BYOK settings, Gemini Nano on-device, Firebase AI Logic) can plug in cleanly.
 */
export interface AIProvider {
  readonly name: string;
  generateReply(payload: AIRequestPayload): Promise<AIAssistantResponse>;
}

export class MissingApiKeyError extends Error {
  readonly code = "MISSING_API_KEY";
  constructor(
    message = "GEMINI_API_KEY is not configured in .env.local on the server."
  ) {
    super(message);
    this.name = "MissingApiKeyError";
  }
}
