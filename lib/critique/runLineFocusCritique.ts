import {
  runWithLangfuseTrace,
  scheduleLangfuseFlush,
  type LangfuseTraceUser,
} from "@/lib/langfuse-server";
import {
  createCritiqueGatewayOpenAI,
  getCritiqueGatewayModelId,
  getCritiqueGatewayProvider,
} from "@/lib/aiGatewayCritique";
import { getCritiqueLlmProvider } from "@/lib/critique/critiqueLlmProvider";
import { createAiObservabilityContext } from "@/lib/openai";
import {
  getCritiqueNetworkRetryDelayMs,
  isRetriableOpenAICritiqueError,
  rethrowIfBadRequest,
  sleepMs,
} from "@/lib/critique/critiqueNetworkRetry";
import {
  buildLineFocusUserPayload,
  LINE_FOCUS_SYSTEM_INSTRUCTIONS,
} from "@/lib/prompts/critique";
import type { LineFeedbackItem } from "@/lib/types";
import { lineFocusCritiqueResponseSchema } from "@/lib/validators";

function gatewayModelSupportsOpenAiJsonObjectMode(modelId: string): boolean {
  return modelId.trim().toLowerCase().startsWith("openai/");
}

/**
 * Lightweight trial pass: critique only the requested lines (not a full critique).
 */
export async function runLineFocusCritique(args: {
  fullText: string;
  focusLines: string[];
  title?: string;
  genre?: string;
  traceUser?: LangfuseTraceUser;
}): Promise<LineFeedbackItem[]> {
  scheduleLangfuseFlush();
  const userContent = buildLineFocusUserPayload({
    fullText: args.fullText,
    focusLines: args.focusLines,
    title: args.title,
    genre: args.genre,
  });
  const gatewayModelId = getCritiqueGatewayModelId();
  const provider = getCritiqueLlmProvider();
  const aiObservabilityContext = createAiObservabilityContext({
    distinctId: args.traceUser?.userId,
    provider: getCritiqueGatewayProvider(gatewayModelId),
  });

  const lineFeedback = await runWithLangfuseTrace(
    {
      traceName: "LineRoom",
      rootObservationName: "lineroom-line-focus",
      tags: ["lineroom", "critique", "trial_line_focus"],
      traceUser: args.traceUser,
      langfuseConfig: {
        traceName: "LineRoom",
        generationName: "lyric-line-focus",
        tags: ["lineroom", "critique", "trial_line_focus"],
      },
    },
    async ({ createTracedOpenAI, setTraceIO }) => {
      const openai = createTracedOpenAI(createCritiqueGatewayOpenAI());

      const completeOnce = async (): Promise<LineFeedbackItem[]> => {
        const completion = await openai.chat.completions.create({
          ...aiObservabilityContext,
          model: gatewayModelId,
          ...(gatewayModelSupportsOpenAiJsonObjectMode(gatewayModelId) ?
            { response_format: { type: "json_object" as const } }
          : {}),
          messages: [
            { role: "system", content: LINE_FOCUS_SYSTEM_INSTRUCTIONS },
            { role: "user", content: userContent },
          ],
        });
        const raw = completion.choices[0]?.message?.content?.trim();
        if (!raw) throw new Error("__EMPTY_MODEL__");
        let json: unknown;
        try {
          json = JSON.parse(raw) as unknown;
        } catch {
          throw new Error("__BAD_JSON__");
        }
        const validated = lineFocusCritiqueResponseSchema.safeParse(json);
        if (!validated.success) throw new Error("__BAD_SHAPE__");
        return validated.data.lineFeedback;
      };

      let items: LineFeedbackItem[];
      try {
        items = await completeOnce();
      } catch (first) {
        rethrowIfBadRequest(first);
        if (isRetriableOpenAICritiqueError(first)) {
          await sleepMs(getCritiqueNetworkRetryDelayMs());
          items = await completeOnce();
        } else {
          const msg = first instanceof Error ? first.message : "";
          if (
            msg === "__EMPTY_MODEL__" ||
            msg === "__BAD_JSON__" ||
            msg === "__BAD_SHAPE__"
          ) {
            items = await completeOnce();
          } else {
            throw first;
          }
        }
      }

      setTraceIO({
        input: {
          focusLines: args.focusLines,
          critiqueLlmProvider: provider,
          critiqueGatewayModel: gatewayModelId,
        },
        output: { lineFeedback: items },
      });
      return items;
    },
  );

  return lineFeedback;
}
