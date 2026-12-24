import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/assistant/route";
import { buildFinanceContextSnapshot } from "@/lib/ai/contextBuilder";
import { calculateDailyPace } from "@/lib/paySchedule";
import { twoAccountState } from "./helpers";

const generateContent = vi.hoisted(() => vi.fn());
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContent };
  },
  ThinkingLevel: {},
}));

const { state } = twoAccountState();
const snapshot = buildFinanceContextSnapshot(
  state,
  calculateDailyPace(100_000, state.paySchedule)
);
const valid = { messages: [{ role: "user", content: "Hello" }], snapshot };

function post(body: unknown, contentType = "application/json") {
  return POST(
    new Request("http://localhost/api/assistant", {
      method: "POST",
      headers: { "Content-Type": contentType },
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  );
}

async function outcome(response: Response) {
  const { error } = (await response.json()) as { error?: string };
  return { status: response.status, error };
}

beforeEach(() => {
  vi.stubEnv("GEMINI_API_KEY", "test-key");
  vi.stubEnv("ASSISTANT_ACCESS_CODE", "");
  generateContent.mockReset().mockResolvedValue({
    text: JSON.stringify({ reply: "Hi", proposedActions: [] }),
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("assistant access", () => {
  it("answers without a code in development", async () => {
    const response = await post(valid);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ reply: "Hi" });
  });

  it("stays off in production until a code is set", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(await outcome(await post(valid))).toEqual({
      status: 403,
      error: "ACCESS_CODE_NOT_SET",
    });
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("asks for the right code when one is set", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ASSISTANT_ACCESS_CODE", "correct horse ₱");
    for (const accessCode of [undefined, "", "wrong", 5, ["correct horse ₱"]]) {
      expect(await outcome(await post({ ...valid, accessCode }))).toEqual({
        status: 401,
        error: "WRONG_ACCESS_CODE",
      });
    }
    expect(generateContent).not.toHaveBeenCalled();
    const response = await post({ ...valid, accessCode: "correct horse ₱" });
    expect(response.status).toBe(200);
  });

  it("never returns the key or the code from GET", async () => {
    vi.stubEnv("GEMINI_API_KEY", "secret-key-value");
    vi.stubEnv("ASSISTANT_ACCESS_CODE", "secret-code-value");
    const text = await (await GET()).text();
    expect(text).not.toContain("secret");
    expect(JSON.parse(text)).toMatchObject({ configured: true, access: "code" });
  });
});

describe("assistant requests", () => {
  it.each([
    ["broken JSON", "{", 400],
    ["null", "null", 400],
    ["no messages", { ...valid, messages: [] }, 400],
    ["no snapshot", { messages: valid.messages }, 400],
    [
      "a fractional balance",
      {
        ...valid,
        snapshot: {
          ...snapshot,
          accounts: [{ ...snapshot.accounts[0], balanceCents: 1.5 }],
        },
      },
      400,
    ],
    ["too much text", { ...valid, padding: "x".repeat(200_001) }, 413],
  ])("refuses %s", async (_name, body, status) => {
    expect((await post(body)).status).toBe(status);
    expect(generateContent).not.toHaveBeenCalled();
  });

  it("refuses the plain-text posts another website could send", async () => {
    expect((await post(valid, "text/plain")).status).toBe(415);
  });

  it("reports a missing key", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    expect(await outcome(await post(valid))).toEqual({
      status: 503,
      error: "MISSING_API_KEY",
    });
  });

  it("keeps the provider's error text away from the browser", async () => {
    generateContent.mockRejectedValue(
      Object.assign(new Error("project 12345 at internal-host"), { status: 500 })
    );
    const response = await post(valid);
    expect(response.status).toBe(502);
    expect(await response.text()).not.toMatch(/12345|internal-host/);
  });

  it("names the usage limit", async () => {
    generateContent.mockRejectedValue(
      Object.assign(new Error("Too many"), { status: 429 })
    );
    expect(await outcome(await post(valid))).toEqual({
      status: 429,
      error: "RATE_LIMITED",
    });
  });
});
