import { afterEach, describe, expect, it, vi } from "vitest";
import type { LanguageModel } from "ai";
import { classifyMailboxEmail } from "../mail/classify-email";
import {
  getAiModel,
  getAiProvider,
  getProviderOptions,
} from "./provider";

const envKeys = [
  "AI_PROVIDER",
  "GEMINI_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "GEMINI_MODEL",
  "OLLAMA_BASE_URL",
  "OLLAMA_MODEL",
] as const;

const originalEnv = Object.fromEntries(
  envKeys.map((key) => [key, process.env[key]]),
);

function expectModelId(model: LanguageModel, expected: string): void {
  if (typeof model === "string") {
    throw new Error("Ожидался экземпляр модели, а не строковый идентификатор");
  }
  expect(model.modelId).toBe(expected);
}

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of envKeys) {
    const value = originalEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("AI provider selection", () => {
  it("keeps Kimi as the backward-compatible default", () => {
    delete process.env.AI_PROVIDER;
    expect(getAiProvider()).toBe("kimi");
    expect(getProviderOptions("kimi", 3500)).toEqual({
      "kimi-gw": { max_completion_tokens: 3500 },
    });
  });

  it("rejects an unknown provider before making a request", () => {
    process.env.AI_PROVIDER = "unknown";
    expect(() => getAiProvider()).toThrow("Допустимые значения");
  });

  it("classifies an email through the Gemini SDK using structured output", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-only-key";
    process.env.GEMINI_MODEL = "gemini-test-model";

    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({
      candidates: [{
        content: {
          role: "model",
          parts: [{
            text: JSON.stringify({
              category: "new_order",
              confidence: 0.98,
              rationale: "Клиент просит поставить товары",
            }),
          }],
        },
        finishReason: "STOP",
      }],
      usageMetadata: {
        promptTokenCount: 100,
        candidatesTokenCount: 30,
        totalTokenCount: 130,
      },
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await classifyMailboxEmail({
      sender: "client@example.com",
      subject: "Новый заказ",
      body: "Прошу поставить бумагу",
    });

    expect(result.category).toBe("new_order");
    expect(result.confidence).toBe(0.98);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [input, init] = fetchMock.mock.calls[0]!;
    expect(String(input)).toContain("gemini-test-model:generateContent");
    expect(new Headers(init?.headers).get("x-goog-api-key")).toBe("test-only-key");
    const requestBody = JSON.parse(String(init?.body)) as {
      generationConfig?: { responseMimeType?: string; responseSchema?: unknown };
    };
    expect(requestBody.generationConfig?.responseMimeType).toBe("application/json");
    expect(requestBody.generationConfig?.responseSchema).toBeTruthy();
  });

  it("constructs a Gemini model without calling the API", async () => {
    process.env.AI_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "test-only-key";
    process.env.GEMINI_MODEL = "gemini-test-model";

    const config = await getAiModel(3500);

    expectModelId(config.model, "gemini-test-model");
    expect(config.maxOutputTokens).toBe(3500);
    expect(config.providerOptions).toEqual({
      google: { structuredOutputs: true },
    });
    expect(JSON.stringify(config.providerOptions)).not.toContain("test-only-key");
  });

  it("requires both Gemini credentials and an explicit model", async () => {
    process.env.AI_PROVIDER = "gemini";
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    await expect(getAiModel(3500)).rejects.toThrow("GEMINI_API_KEY");

    process.env.GEMINI_API_KEY = "test-only-key";
    delete process.env.GEMINI_MODEL;
    await expect(getAiModel(3500)).rejects.toThrow("GEMINI_MODEL");
  });

  it("uses the explicitly selected Ollama model", async () => {
    process.env.AI_PROVIDER = "ollama";
    process.env.OLLAMA_BASE_URL = "http://127.0.0.1:11434/v1/";
    process.env.OLLAMA_MODEL = "qwen2.5:3b";

    const config = await getAiModel(900);

    expectModelId(config.model, "qwen2.5:3b");
    expect(config.maxOutputTokens).toBe(900);
  });
});
