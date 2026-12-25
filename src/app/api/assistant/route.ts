import { NextResponse } from "next/server";
import {
  createAIProvider,
  DEFAULT_GEMINI_MODEL,
  normalizeThinkingLevel,
} from "@/lib/ai/provider";
import {
  assistantAccess,
  isAccessCodeValid,
  MAX_MESSAGE_CHARS,
  parseAssistantRequest,
  readLimitedText,
} from "@/lib/ai/requestGuard";
import { MissingApiKeyError } from "@/lib/ai/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function refuse(status: number, error: string, message: string) {
  return NextResponse.json({ error, message }, { status });
}

const locked = () =>
  refuse(
    403,
    "ACCESS_CODE_NOT_SET",
    "The assistant is off on this deployment. Set ASSISTANT_ACCESS_CODE on the server to turn it on."
  );

const missingKey = () =>
  NextResponse.json(
    {
      error: "MISSING_API_KEY",
      configured: false,
      message:
        "GEMINI_API_KEY is not set on the server. Add it and restart to turn on the assistant.",
    },
    { status: 503 }
  );

/** Tells the drawer what it needs before the first message. Never includes the key. */
export async function GET() {
  return NextResponse.json({
    configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    access: assistantAccess(),
    model: process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL,
    thinkingLevel: normalizeThinkingLevel(process.env.GEMINI_THINKING_LEVEL),
  });
}

export async function POST(request: Request) {
  // Another website can only send JSON here after a preflight, which fails. The
  // exact type matters: "text/plain; x=application/json" needs no preflight.
  const contentType = request.headers.get("content-type")?.split(";")[0];
  if (contentType?.trim().toLowerCase() !== "application/json") {
    return refuse(415, "INVALID_REQUEST", "Send JSON.");
  }
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") {
    return refuse(403, "INVALID_REQUEST", "Open the assistant in the app.");
  }
  if (assistantAccess() === "locked") return locked();

  let body: unknown;
  try {
    const text = await readLimitedText(request);
    if (text === null) {
      return refuse(
        413,
        "REQUEST_TOO_LARGE",
        "That is too much for one message. Clear the conversation and try a shorter one."
      );
    }
    body = JSON.parse(text);
  } catch {
    return refuse(400, "INVALID_REQUEST", "The request is not valid JSON.");
  }

  if (
    assistantAccess() === "code" &&
    !isAccessCodeValid((body as { accessCode?: unknown } | null)?.accessCode)
  ) {
    return refuse(401, "WRONG_ACCESS_CODE", "That access code is not right.");
  }

  const payload = parseAssistantRequest(body);
  if (payload === "too_long") {
    return refuse(
      413,
      "MESSAGE_TOO_LONG",
      `That message is longer than ${MAX_MESSAGE_CHARS.toLocaleString("en")} characters. Send it in smaller parts.`
    );
  }
  if (!payload) {
    return refuse(
      400,
      "INVALID_REQUEST",
      "Expected a message and a finance snapshot."
    );
  }

  try {
    return NextResponse.json(await createAIProvider().generateReply(payload));
  } catch (err) {
    if (err instanceof MissingApiKeyError) return missingKey();

    const status = (err as { status?: unknown } | null)?.status;
    const detail = err instanceof Error ? err.message : String(err);
    if (status === 429 || /rate.?limit|quota|resource_exhausted/i.test(detail)) {
      return refuse(
        429,
        "RATE_LIMITED",
        "Gemini's usage limit is reached. Wait a minute and try again."
      );
    }
    // The provider's text can name internals, so it goes to the server log only.
    console.error("Assistant request failed:", status ?? "", detail);
    return refuse(
      502,
      "PROVIDER_ERROR",
      status === 400 || status === 401 || status === 403
        ? "Gemini refused the request. Check the API key and model name on the server."
        : "Gemini did not answer. Try again in a moment."
    );
  }
}
