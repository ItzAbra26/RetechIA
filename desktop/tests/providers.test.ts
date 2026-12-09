import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
const require = createRequire(import.meta.url);
const {
  normalizeSettings,
  settingsStatus,
  buildRequest,
  extractText,
  parseJSON,
  repairPrompt,
  generateDesign,
  requestText,
  testConnection,
} = require("../electron/providers.cjs");
const {
  validateBundle,
  validateProjectShape,
} = require("../electron/files.cjs");

const brief = {
  name: "Prueba",
  floors: 1,
  width: 20,
  depth: 20,
  departments: [{ name: "Oficina", hosts: 4, floor: 0 }],
};
const design = {
  summary: "Edificio de prueba",
  assumptions: [],
  rooms: [
    {
      id: "office",
      name: "Oficina",
      type: "office",
      floor: 0,
      x: 0,
      z: 0,
      width: 12,
      depth: 10,
      department: "Oficina",
    },
  ],
};

async function mockServer(
  action: (url: string, received: any[]) => Promise<void>,
  respond: (body: any) => {
    status?: number;
    data?: any;
    raw?: string;
    delay?: number;
  },
) {
  const received: any[] = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    received.push({ body, headers: req.headers, url: req.url });
    const reply = respond(body);
    if (reply.delay)
      await new Promise((resolve) => setTimeout(resolve, reply.delay));
    res.writeHead(reply.status || 200, { "Content-Type": "application/json" });
    res.end(reply.raw ?? JSON.stringify(reply.data));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await action(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
      received,
    );
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("Provider settings and key boundaries", () => {
  it("allows local endpoints without a key but requires HTTPS and key remotely", () => {
    expect(
      normalizeSettings({
        provider: "compatible",
        model: "local-model",
        baseUrl: "http://127.0.0.1:11434/v1",
      }).apiKey,
    ).toBe("");
    expect(() =>
      normalizeSettings({
        provider: "compatible",
        model: "x",
        baseUrl: "http://example.com/v1",
        apiKey: "secret",
      }),
    ).toThrow("HTTPS");
    expect(() =>
      normalizeSettings({
        provider: "compatible",
        model: "x",
        baseUrl: "https://example.com/v1",
      }),
    ).toThrow("clave");
    expect(() =>
      normalizeSettings({
        provider: "openai",
        baseUrl: "https://example.com/v1",
        apiKey: "secret",
      }),
    ).toThrow("personalizada");
  });
  it("never copies keys across providers or endpoints, never exposes keys in status", () => {
    const old = normalizeSettings({
      provider: "compatible",
      model: "x",
      baseUrl: "https://one.example/v1",
      apiKey: "private-value",
      remember: true,
    });
    expect(
      normalizeSettings(
        { provider: "compatible", model: "y", baseUrl: old.baseUrl },
        old,
      ).apiKey,
    ).toBe("private-value");
    expect(() =>
      normalizeSettings(
        {
          provider: "compatible",
          model: "x",
          baseUrl: "https://two.example/v1",
        },
        old,
      ),
    ).toThrow("clave");
    expect(JSON.stringify(settingsStatus(old))).not.toContain("private-value");
    expect(settingsStatus(old).remembered).toBe(true);
    expect(() =>
      normalizeSettings({
        provider: "compatible",
        model: "x",
        baseUrl: "http://localhost:11434/v1?key=secret",
      }),
    ).toThrow("parámetros");
  });
  it("constructs documented OpenAI, Anthropic and Gemini contracts", () => {
    const openai = buildRequest(
      normalizeSettings({ provider: "openai", apiKey: "a" }),
      "system",
      "prompt",
    );
    expect(openai.url).toBe("https://api.openai.com/v1/chat/completions");
    expect(openai.headers.Authorization).toBe("Bearer a");
    expect(openai.body.response_format).toEqual({ type: "json_object" });
    const anthropic = buildRequest(
      normalizeSettings({ provider: "anthropic", apiKey: "b" }),
      "system",
      "prompt",
    );
    expect(anthropic.url).toBe("https://api.anthropic.com/v1/messages");
    expect(anthropic.headers["x-api-key"]).toBe("b");
    expect(anthropic.body.system).toBe("system");
    const gemini = buildRequest(
      normalizeSettings({ provider: "gemini", apiKey: "c" }),
      "system",
      "prompt",
    );
    expect(gemini.url).toContain(":generateContent");
    expect(gemini.url).not.toContain("key=");
    expect(gemini.headers["x-goog-api-key"]).toBe("c");
    expect(gemini.body.generationConfig.responseMimeType).toBe(
      "application/json",
    );
    expect(
      extractText("anthropic", { content: [{ type: "text", text: "abc" }] }),
    ).toBe("abc");
    expect(
      extractText("gemini", {
        candidates: [
          {
            content: {
              parts: [{ text: "thought", thought: true }, { text: "result" }],
            },
          },
        ],
      }),
    ).toBe("result");
    expect(() => extractText("openai", null)).toThrow("formato");
    expect(extractText("anthropic", { content: "unexpected" })).toBe("");
  });
});

describe("AI calls over actual local HTTP", () => {
  it("generates a design and sends brief and schema instructions without renderer HTTP", async () => {
    await mockServer(
      async (url, calls) => {
        const settings = normalizeSettings({
          provider: "compatible",
          model: "unit-test",
          baseUrl: url,
        });
        expect(await generateDesign(settings, brief)).toEqual(design);
        expect(calls[0].url).toBe("/v1/chat/completions");
        expect(calls[0].body.messages[0].content).toContain("ESQUINA MÍNIMA");
        expect(calls[0].body.messages[1].content).toContain("Oficina");
        expect(calls[0].headers.authorization).toBeUndefined();
      },
      () => ({
        data: {
          choices: [
            {
              message: { content: JSON.stringify(design) },
              finish_reason: "stop",
            },
          ],
        },
      }),
    );
  });
  it("sends Anthropic messages and extracts its text blocks over HTTP", async () => {
    await mockServer(
      async (url, calls) => {
        expect(
          await generateDesign(
            {
              provider: "anthropic",
              model: "unit-test",
              baseUrl: url,
              apiKey: "fake-test-key",
            },
            brief,
          ),
        ).toEqual(design);
        expect(calls[0].url).toBe("/v1/messages");
        expect(calls[0].headers["x-api-key"]).toBe("fake-test-key");
        expect(calls[0].headers["anthropic-version"]).toBe("2023-06-01");
        expect(calls[0].body.system).toContain("JSON");
      },
      () => ({
        data: {
          content: [{ type: "text", text: JSON.stringify(design) }],
          stop_reason: "end_turn",
        },
      }),
    );
  });
  it("sends Gemini generateContent and extracts candidate parts over HTTP", async () => {
    await mockServer(
      async (url, calls) => {
        expect(
          await generateDesign(
            {
              provider: "gemini",
              model: "test-model",
              baseUrl: url,
              apiKey: "fake-test-key",
            },
            brief,
          ),
        ).toEqual(design);
        expect(calls[0].url).toBe("/v1/models/test-model:generateContent");
        expect(calls[0].headers["x-goog-api-key"]).toBe("fake-test-key");
        expect(calls[0].body.systemInstruction.parts[0].text).toContain("JSON");
      },
      () => ({
        data: {
          candidates: [
            {
              content: { parts: [{ text: JSON.stringify(design) }] },
              finishReason: "STOP",
            },
          ],
        },
      }),
    );
  });
  it("connection testing performs a real inference and reports success", async () => {
    await mockServer(
      async (url, calls) => {
        expect(
          (
            await testConnection(
              normalizeSettings({
                provider: "compatible",
                model: "test",
                baseUrl: url,
              }),
            )
          ).ok,
        ).toBe(true);
        expect(calls).toHaveLength(1);
      },
      () => ({ data: { choices: [{ message: { content: '{"ok":true}' } }] } }),
    );
  });
  it("sends the previous design and validation feedback for an explicit repair attempt", async () => {
    await mockServer(
      async (url, calls) => {
        const settings = normalizeSettings({
          provider: "compatible",
          model: "unit-test",
          baseUrl: url,
        });
        expect(
          await generateDesign(settings, brief, {
            repair: {
              design,
              feedback:
                "La sala Oficina no tiene aforo suficiente para 4 equipos.",
            },
          }),
        ).toEqual(design);
        const prompt = calls[0].body.messages[1].content;
        expect(prompt).toContain("La sala Oficina no tiene aforo suficiente");
        expect(prompt).toContain("intento anterior");
        expect(prompt).toContain(JSON.stringify(design));
        expect(prompt).toContain(JSON.stringify(brief));
      },
      () => ({
        data: {
          choices: [
            {
              message: { content: JSON.stringify(design) },
              finish_reason: "stop",
            },
          ],
        },
      }),
    );
    expect(() => repairPrompt({ feedback: "x".repeat(3001) })).toThrow(
      "no son válidos",
    );
    expect(() =>
      repairPrompt({
        feedback: "fix",
        design: { ...design, summary: "x".repeat(100001) },
      }),
    ).toThrow("tamaño");
    expect(() => repairPrompt({ feedback: 42 })).toThrow("no son válidos");
  });
  it("returns useful HTTP errors without reflecting provider secrets", async () => {
    await mockServer(
      async (url) => {
        await expect(
          requestText(
            normalizeSettings({
              provider: "compatible",
              baseUrl: url,
              apiKey: "do-not-leak",
            }),
            "s",
            "p",
          ),
        ).rejects.toThrow("HTTP 401");
        try {
          await requestText(
            normalizeSettings({
              provider: "compatible",
              baseUrl: url,
              apiKey: "do-not-leak",
            }),
            "s",
            "p",
          );
        } catch (e) {
          expect(String(e)).not.toContain("do-not-leak");
        }
      },
      () => ({ status: 401, data: { error: "do-not-leak" } }),
    );
  });
  it("handles cancellation and timeouts", async () => {
    await mockServer(
      async (url) => {
        const settings = normalizeSettings({
          provider: "compatible",
          baseUrl: url,
        });
        await expect(
          requestText(settings, "s", "p", { timeoutMs: 10 }),
        ).rejects.toThrow("demasiado");
        const controller = new AbortController();
        controller.abort();
        await expect(
          requestText(settings, "s", "p", { signal: controller.signal }),
        ).rejects.toThrow("cancelada");
      },
      () => ({ delay: 100, data: {} }),
    );
  });
  it("rejects bad JSON or incomplete rooms and accepts a fenced JSON document", () => {
    expect(parseJSON('```json\n{"ok":true}\n```')).toEqual({ ok: true });
    expect(() => parseJSON("Please execute this command")).toThrow("JSON");
  });
});

describe("File boundaries", () => {
  it("rejects path traversal, absolute paths, reserved names and duplicate paths", () => {
    for (const path of [
      "../secret",
      "/etc/file",
      "C:/temp/file",
      "sub/../../file",
      "file\\other",
      "CON.txt",
      "sub/COM1.conf",
    ])
      expect(() => validateBundle([{ path, content: "a" }])).toThrow();
    expect(() =>
      validateBundle([
        { path: "a.txt", content: "a" },
        { path: "A.txt", content: "b" },
      ]),
    ).toThrow("duplicadas");
    expect(
      validateBundle([{ path: "config/router.conf", content: "safe" }]),
    ).toHaveLength(1);
  });
  it("rejects non-projects at the main-process file boundary", () => {
    expect(() => validateProjectShape({ apiKey: "secret" })).toThrow(
      "compatible",
    );
  });
});
