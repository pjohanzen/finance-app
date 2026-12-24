/** Kept apart from the finance data, so it never ends up in a backup file. */
const ACCESS_CODE_KEY = "payday_finance_router_assistant_code";

export function readAccessCode(): string {
  try {
    return window.localStorage.getItem(ACCESS_CODE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveAccessCode(code: string): void {
  try {
    if (code) window.localStorage.setItem(ACCESS_CODE_KEY, code);
    else window.localStorage.removeItem(ACCESS_CODE_KEY);
  } catch {
    // Storage is blocked. The user will be asked for the code again.
  }
}
