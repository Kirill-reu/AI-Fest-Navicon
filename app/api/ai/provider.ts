import "dotenv/config";

import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import { AiMisconfigured, createKimiGateway, listModels } from "./ai-client";

export type AiProvider = "kimi" | "gemini" | "ollama";
type AiProviderOptions = Record<string, Record<string, boolean | number>>;

interface AiModelConfig {
  model: LanguageModel;
  providerOptions?: AiProviderOptions;
  maxOutputTokens?: number;
}

let cachedKimi: ReturnType<typeof createKimiGateway> | undefined;
let cachedGemini: ReturnType<typeof createGoogleGenerativeAI> | undefined;
let cachedOllama: ReturnType<typeof createOpenAICompatible> | undefined;

function readEnv(key: string): string | undefined {
  const value = process.env[key]?.trim();
  return value || undefined;
}

function requiredEnv(key: string, provider: AiProvider): string {
  const value = readEnv(key);
  if (!value) {
    throw new AiMisconfigured(
      `Для AI_PROVIDER=${provider} укажите ${key} в серверном .env`,
    );
  }
  return value;
}

export function getAiProvider(): AiProvider {
  const provider = (readEnv("AI_PROVIDER") ?? "kimi").toLowerCase();
  if (provider === "kimi" || provider === "gemini" || provider === "ollama") {
    return provider;
  }
  throw new AiMisconfigured(
    `Неизвестный AI_PROVIDER=${provider}. Допустимые значения: kimi, gemini, ollama`,
  );
}

export function getProviderOptions(
  provider: AiProvider,
  maxOutputTokens: number,
): AiProviderOptions | undefined {
  if (provider === "kimi") {
    return { "kimi-gw": { max_completion_tokens: maxOutputTokens } };
  }
  if (provider === "gemini") {
    return { google: { structuredOutputs: true } };
  }
  return undefined;
}

/**
 * Выбирает модель на backend. Секреты не попадают в браузер и не возвращаются
 * из этой функции — наружу передаётся только готовая конфигурация AI SDK.
 */
export async function getAiModel(maxOutputTokens: number): Promise<AiModelConfig> {
  const provider = getAiProvider();
  const providerOptions = getProviderOptions(provider, maxOutputTokens);

  if (provider === "gemini") {
    const apiKey =
      readEnv("GEMINI_API_KEY") ?? readEnv("GOOGLE_GENERATIVE_AI_API_KEY");
    if (!apiKey) {
      throw new AiMisconfigured(
        "Для AI_PROVIDER=gemini укажите GEMINI_API_KEY в серверном .env",
      );
    }
    const modelId = requiredEnv("GEMINI_MODEL", provider);
    cachedGemini ??= createGoogleGenerativeAI({ apiKey });
    return {
      model: cachedGemini(modelId),
      providerOptions,
      maxOutputTokens,
    };
  }

  if (provider === "ollama") {
    const baseURL = requiredEnv("OLLAMA_BASE_URL", provider).replace(/\/+$/, "");
    const modelId = requiredEnv("OLLAMA_MODEL", provider);
    cachedOllama ??= createOpenAICompatible({
      name: "ollama",
      baseURL,
      apiKey: readEnv("OLLAMA_API_KEY") ?? "ollama",
      includeUsage: true,
      supportsStructuredOutputs: true,
    });
    return {
      model: cachedOllama(modelId),
      maxOutputTokens,
    };
  }

  cachedKimi ??= createKimiGateway();
  const { defaultModelId } = await listModels();
  return {
    model: cachedKimi(defaultModelId),
    providerOptions,
  };
}
