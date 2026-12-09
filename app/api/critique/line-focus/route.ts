import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth/guards";
import { runLineFocusCritique } from "@/lib/critique/runLineFocusCritique";
import { buildLangfuseTraceUser } from "@/lib/langfuse/traceUser";
import { lineFocusCritiqueRequestSchema } from "@/lib/validators";
import { createClient } from "@/lib/supabase/server";

/**
 * Trial /lineroom helper: line-only critique for revised lines missing feedback.
 * Does not consume free critique quota and does not replace the full critique.
 */
export async function POST(req: Request) {
  const supabase = await createClient();
  const user = await getAuthUser(supabase);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = lineFocusCritiqueRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  if (
    !process.env.AI_GATEWAY_API_KEY?.trim() &&
    !process.env.VERCEL_AI_GATEWAY_API_KEY?.trim()
  ) {
    return NextResponse.json(
      {
        error:
          "Server is not configured with AI_GATEWAY_API_KEY (critique uses Vercel AI Gateway)",
      },
      { status: 503 },
    );
  }

  const payload = parsed.data;
  try {
    const profileResult = await supabase
      .from("profiles")
      .select("display_name, email")
      .eq("id", user.id)
      .maybeSingle();
    const traceUser = buildLangfuseTraceUser(user, profileResult.data);
    const lineFeedback = await runLineFocusCritique({
      fullText: payload.fullText,
      focusLines: payload.focusLines,
      title: payload.title,
      genre: payload.genre,
      traceUser,
    });
    return NextResponse.json({ lineFeedback });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    if (message === "AI_GATEWAY_API_KEY is not set") {
      return NextResponse.json(
        {
          error:
            "Server is not configured with AI_GATEWAY_API_KEY (critique uses Vercel AI Gateway)",
        },
        { status: 503 },
      );
    }
    console.error("[critique/line-focus]", message);
    return NextResponse.json(
      { error: "Line focus critique failed." },
      { status: 500 },
    );
  }
}
