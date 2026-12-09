import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { deflateSync } from "node:zlib";
import type { AddressInfo } from "node:net";
const require = createRequire(import.meta.url);
const {
  validateFloorPlans,
  generateDesign,
  buildRequest,
} = require("../electron/providers.cjs");

// Synthetic fixtures: no customer plans are persisted by these tests.
function crc32(bytes: Buffer) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Buffer) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4);
  const crc = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, crc]);
}
function png(width = 64, height = 64, metadataBytes = 0) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const scan = Buffer.alloc((width * 3 + 1) * height, 255);
  for (let row = 0; row < height; row++) scan[row * (width * 3 + 1)] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    ...(metadataBytes
      ? [
          pngChunk(
            "tEXt",
            Buffer.concat([
              Buffer.from("fixture\0"),
              Buffer.alloc(metadataBytes, 65),
            ]),
          ),
        ]
      : []),
    pngChunk("IDAT", deflateSync(scan)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]).toString("base64");
}
const jpeg64 =
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCABAAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD9U6KKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKAP/2Q==";
const ground = {
  id: "floor-ground",
  name: "edificio.pdf",
  mimeType: "image/png",
  data: png(),
  floor: 0,
  width: 64,
  height: 64,
  page: 1,
  reference: "Fachada horizontal de 20 metros",
};
const upper = {
  id: "floor-upper",
  name: "edificio.pdf",
  mimeType: "image/jpeg",
  data: jpeg64,
  floor: 1,
  width: 64,
  height: 64,
  page: 2,
  reference: "Pasillo vertical de 12 metros",
};
const brief = {
  name: "Planos",
  floors: 2,
  width: 20,
  depth: 20,
  departments: [{ name: "Oficina", hosts: 4, floor: 0 }],
};
const design = {
  summary: "Plano conceptual",
  assumptions: ["Se simplifican las estancias a rectángulos"],
  rooms: [
    {
      id: "office",
      name: "Oficina",
      type: "office",
      floor: 0,
      x: 0,
      z: 0,
      width: 10,
      depth: 8,
      department: "Oficina",
    },
  ],
};

async function mockProvider(
  provider: string,
  action: (url: string, calls: any[]) => Promise<void>,
  status = 200,
) {
  const calls: any[] = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    calls.push({ body: JSON.parse(raw), url: req.url, headers: req.headers });
    const text = JSON.stringify(design);
    const data =
      status !== 200
        ? { error: "do-not-reflect-provider-body" }
        : provider === "anthropic"
          ? { content: [{ type: "text", text }], stop_reason: "end_turn" }
          : provider === "gemini"
            ? {
                candidates: [
                  { content: { parts: [{ text }] }, finishReason: "STOP" },
                ],
              }
            : {
                choices: [
                  { message: { content: text }, finish_reason: "stop" },
                ],
              };
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(data));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await action(
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
      calls,
    );
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function contentFor(provider: string, body: any) {
  return provider === "gemini"
    ? body.contents[0].parts
    : body.messages[provider === "anthropic" ? 0 : 1].content;
}

describe("Floor plan validation at the provider boundary", () => {
  it("accepts actual PNG and JPEG headers, returns a sorted sanitized copy", () => {
    const checked = validateFloorPlans(
      [{ ...upper, ignored: "do not forward" }, ground],
      2,
    );
    expect(checked.map((image: any) => image.floor)).toEqual([0, 1]);
    expect(checked[0].data).toBe(ground.data);
    expect(checked[1].data).toBe(upper.data);
    expect(checked[1]).not.toHaveProperty("ignored");
  });
  it("rejects file types, malformed base64, mismatched signatures and dimensions", () => {
    for (const changed of [
      { mimeType: "image/svg+xml" },
      { data: "data:image/png;base64," + ground.data },
      { data: "not base64!" },
      { data: Buffer.from("<svg>not an image</svg>").toString("base64") },
      { mimeType: "image/jpeg" },
      { width: 65 },
      { width: 63 },
      { height: 2401 },
      { width: 2400, height: 2400 },
      { data: ground.data.slice(0, -4) },
    ])
      expect(() =>
        validateFloorPlans([{ ...ground, ...changed }], 2),
      ).toThrow();
  });
  it("rejects duplicate floors and IDs, out-of-range floors and unsafe metadata", () => {
    expect(() =>
      validateFloorPlans([ground, { ...upper, floor: 0 }], 2),
    ).toThrow("duplicada");
    expect(() =>
      validateFloorPlans([ground, { ...upper, id: ground.id }], 2),
    ).toThrow("únicos");
    for (const changed of [
      { floor: -1 },
      { floor: 2 },
      { floor: 0.5 },
      { id: "../image" },
      { id: "x".repeat(65) },
      { name: "../plan.png" },
      { name: "plan.svg" },
      { name: "x".repeat(201) },
      { reference: "x".repeat(501) },
      { page: 0 },
      { page: 1001 },
    ])
      expect(() =>
        validateFloorPlans([{ ...ground, ...changed }], 2),
      ).toThrow();
    expect(() =>
      validateFloorPlans(
        Array.from({ length: 7 }, () => ground),
        6,
      ),
    ).toThrow("hasta 6");
  });
  it("enforces per-image 2 MB and total 8 MB decoded byte limits", () => {
    expect(() =>
      validateFloorPlans([{ ...ground, data: png(64, 64, 2_000_000) }], 1),
    ).toThrow("2 MB");
    const payload = png(64, 64, 1_650_000);
    expect(() =>
      validateFloorPlans(
        Array.from({ length: 5 }, (_, floor) => ({
          ...ground,
          id: `image-${floor}`,
          floor,
          data: payload,
        })),
        5,
      ),
    ).toThrow("8 MB");
  });
});

describe("Multimodal request contracts over actual local HTTP", () => {
  for (const provider of ["openai", "compatible", "anthropic", "gemini"]) {
    it(`${provider}: sends all image bytes with matching floor, page and scale labels`, async () => {
      await mockProvider(provider, async (url, calls) => {
        expect(
          await generateDesign(
            {
              provider,
              model: "vision-test",
              baseUrl: url,
              apiKey: "test-key",
            },
            brief,
            { floorPlans: [upper, ground] },
          ),
        ).toEqual(design);
        expect(calls).toHaveLength(1);
        const body = calls[0].body;
        const content = contentFor(provider, body);
        expect(Array.isArray(content)).toBe(true);
        const texts = content
          .filter((part: any) => typeof part.text === "string")
          .map((part: any) => part.text)
          .join("\n");
        expect(texts).toContain("planta 1");
        expect(texts).toContain("planta 2");
        expect(texts).toContain("página 1");
        expect(texts).toContain("página 2");
        expect(texts).toContain("edificio.pdf");
        expect(texts).toContain(ground.reference);
        expect(texts).toContain(upper.reference);
        expect(texts.indexOf("planta 1")).toBeLessThan(
          texts.indexOf("planta 2"),
        );
        const system =
          provider === "anthropic"
            ? body.system
            : provider === "gemini"
              ? body.systemInstruction.parts[0].text
              : body.messages[0].content;
        expect(system).toContain("planos reales");
        expect(system).toContain("CAD/BIM");
        expect(system).toContain("ilegibles");
        if (provider === "anthropic") {
          expect(
            content
              .filter((part: any) => part.type === "image")
              .map((part: any) => part.source),
          ).toEqual([
            { type: "base64", media_type: "image/png", data: ground.data },
            { type: "base64", media_type: "image/jpeg", data: upper.data },
          ]);
        } else if (provider === "gemini") {
          expect(
            content
              .filter((part: any) => part.inlineData)
              .map((part: any) => part.inlineData),
          ).toEqual([
            { mimeType: "image/png", data: ground.data },
            { mimeType: "image/jpeg", data: upper.data },
          ]);
        } else {
          expect(
            content
              .filter((part: any) => part.type === "image_url")
              .map((part: any) => part.image_url),
          ).toEqual([
            { url: `data:image/png;base64,${ground.data}`, detail: "high" },
            { url: `data:image/jpeg;base64,${upper.data}`, detail: "high" },
          ]);
        }
      });
    });
  }
  it("resends the same floor plans on geometric repair, together with the previous design and feedback", async () => {
    await mockProvider("compatible", async (url, calls) => {
      const settings = {
        provider: "compatible",
        model: "vision-test",
        baseUrl: url,
      };
      await generateDesign(settings, brief, { floorPlans: [ground] });
      await generateDesign(settings, brief, {
        floorPlans: [ground],
        repair: {
          design,
          feedback: "La oficina se solapa con la sala técnica",
        },
      });
      expect(calls).toHaveLength(2);
      const before = contentFor("compatible", calls[0].body);
      const after = contentFor("compatible", calls[1].body);
      expect(after.filter((part: any) => part.type === "image_url")).toEqual(
        before.filter((part: any) => part.type === "image_url"),
      );
      const text = after
        .filter((part: any) => part.text)
        .map((part: any) => part.text)
        .join("\n");
      expect(text).toContain("La oficina se solapa");
      expect(text).toContain(JSON.stringify(design));
    });
  });
  it("reports missing vision support clearly on image HTTP 400 without reflecting the provider body", async () => {
    await mockProvider(
      "compatible",
      async (url) => {
        await expect(
          generateDesign(
            { provider: "compatible", model: "text-only", baseUrl: url },
            brief,
            { floorPlans: [ground] },
          ),
        ).rejects.toThrow("modelo con visión");
      },
      400,
    );
  });
  it("keeps the old text-only formats when no plans are attached", () => {
    for (const provider of ["openai", "compatible", "anthropic"]) {
      const body = buildRequest(
        { provider, model: "test", baseUrl: "https://example.test/v1" },
        "system",
        "prompt",
      ).body;
      expect(contentFor(provider, body)).toBe("prompt");
    }
    expect(
      contentFor(
        "gemini",
        buildRequest(
          {
            provider: "gemini",
            model: "test",
            baseUrl: "https://example.test/v1",
          },
          "system",
          "prompt",
        ).body,
      ),
    ).toEqual([{ text: "prompt" }]);
  });
});
