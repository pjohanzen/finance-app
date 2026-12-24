import { NextResponse } from "next/server";
import {
  createAIProvider,
  DEFAULT_GEMINI_MODEL,
  normalizeThinkingLevel,
} from "@/lib/ai/provider";
import { AIRequestPayload, MissingApiKeyError } from "@/lib/ai/types";

export async function GET() {
  const configured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const thinkingLevel = normalizeThinkingLevel(
    process.env.GEMINI_THINKING_LEVEL
  );
  return NextResponse.json({ configured, model, thinkingLevel });
}

export async function POST(request: Request) {
  try {
    const provider = createAIProvider();
    const body = (await request.json()) as Partial<AIRequestPayload>;

    if (
      !body ||
      !Array.isArray(body.messages) ||
      body.messages.length === 0 ||
      !body.snapshot
    ) {
      return NextResponse.json(
        {
          error: "INVALID_REQUEST",
          message: "Expected messages array and finance snapshot.",
        },
        { status: 400 }
      );
    }

    const sanitizedMessages = body.messages
      .filter(
        (m) =>
          m &&
          (m.role === "user" || m.role === "assistant") &&
          typeof m.content === "string" &&
          m.content.trim().length > 0
      )
      .slice(-20)
      .map((m) => ({
        role: m.role,
        content: m.content.trim().slice(0, 4000),
      }));

    if (sanitizedMessages.length === 0) {
      return NextResponse.json(
        {
          error: "INVALID_REQUEST",
          message: "No valid user message provided.",
        },
        { status: 400 }
      );
    }

    const result = await provider.generateReply({
      messages: sanitizedMessages,
      snapshot: body.snapshot,
    });

    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof MissingApiKeyError) {
      return NextResponse.json(
        {
          error: "MISSING_API_KEY",
          configured: false,
          message:
            "GEMINI_API_KEY is not configured. Add it to .env.local and restart the dev server to enable your Gemini assistant.",
        },
        { status: 503 }
      );
    }

    const errStatus =
      typeof (err as { status?: unknown })?.status === "number"
        ? (err as { status: number }).status
        : null;
    const message =
      err instanceof Error ? err.message : "Assistant request failed.";

    if (
      errStatus === 429 ||
      message.includes("429") ||
      /rate.?limit|quota|resource_exhausted/i.test(message)
    ) {
      return NextResponse.json(
        {
          error: "RATE_LIMITED",
          message:
            "Gemini free-tier rate limit reached. Wait a few seconds and try again.",
        },
        { status: 429 }
      );
    }

    return NextResponse.json(
      {
        error: "PROVIDER_ERROR",
        message,
      },
      { status: 502 }
    );
  }
}
