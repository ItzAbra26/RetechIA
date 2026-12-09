"use strict";
const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { StringDecoder } = require("node:string_decoder");

const CLI_PROVIDERS = new Set(["codex-cli", "claude-cli"]);
const isCLI = (provider) => CLI_PROVIDERS.has(provider);

async function regularFile(filename) {
  try {
    return (await fs.stat(filename)).isFile();
  } catch {
    return false;
  }
}
async function resolveCLI(provider, customPath = "") {
  if (!isCLI(provider)) throw new Error("Proveedor CLI no válido.");
  const name = provider === "codex-cli" ? "codex" : "claude";
  const directories = (process.env.PATH || "")
    .split(path.delimiter)
    .map((dir) => dir.replace(/^"|"$/g, ""));
  const candidates = customPath
    ? [customPath]
    : directories.flatMap((dir) =>
        process.platform === "win32"
          ? [path.join(dir, `${name}.exe`), path.join(dir, `${name}.cmd`)]
          : [path.join(dir, name)],
      );
  if (!customPath && process.platform === "win32") {
    candidates.push(
      path.join(
        process.env.LOCALAPPDATA || "",
        "Microsoft",
        "WinGet",
        "Links",
        `${name}.exe`,
      ),
    );
    const packages = path.join(
      process.env.LOCALAPPDATA || "",
      "Microsoft",
      "WindowsApps",
    );
    candidates.push(path.join(packages, `${name}.exe`));
    // The Codex desktop package can install a native CLI outside the inherited PATH.
    if (name === "codex") {
      const apps = path.join(
        process.env.ProgramFiles || "C:\\Program Files",
        "WindowsApps",
      );
      try {
        const packages = (await fs.readdir(apps))
          .filter((entry) => /^OpenAI\.Codex_/.test(entry))
          .sort()
          .reverse();
        candidates.push(
          ...packages.map((entry) =>
            path.join(apps, entry, "app", "resources", "codex.exe"),
          ),
        );
      } catch {
        /* Optional packaged installation may not be readable. */
      }
    }
  }
  for (const candidate of candidates) {
    if (
      !candidate ||
      !path.isAbsolute(candidate) ||
      /^\\\\/.test(candidate) ||
      !(await regularFile(candidate))
    )
      continue;
    if (/\.cmd$/i.test(candidate)) {
      // Resolve official npm entry points directly instead of executing a shell shim.
      const entry = path.join(
        path.dirname(candidate),
        "node_modules",
        name === "codex"
          ? "@openai/codex/bin/codex.js"
          : "@anthropic-ai/claude-code/cli.js",
      );
      if (!(await regularFile(entry))) continue;
      for (const dir of directories) {
        const node = path.join(
          dir,
          process.platform === "win32" ? "node.exe" : "node",
        );
        if (await regularFile(node))
          return { executable: node, prefix: [entry], path: candidate, name };
      }
      continue;
    }
    if (process.platform === "win32" && !/\.exe$/i.test(candidate)) continue;
    return { executable: candidate, prefix: [], path: candidate, name };
  }
  throw new Error(
    `No se encuentra ${name}. Instala la CLI oficial o elige su ejecutable en Conectar mi IA.`,
  );
}

function runProcess(
  binary,
  args,
  { input = "", cwd, signal, timeoutMs = 180000, env = process.env } = {},
) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("Consulta cancelada."));
    const child = spawn(binary.executable, [...binary.prefix, ...args], {
      cwd,
      env,
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "",
      stderr = "",
      bytes = 0,
      reason = "",
      settled = false;
    const outDecoder = new StringDecoder("utf8"),
      errDecoder = new StringDecoder("utf8");
    const stop = (message) => {
      if (reason) return;
      reason = message;
      if (process.platform === "win32" && child.pid) {
        const killer = spawn(
          path.join(
            process.env.SystemRoot || "C:\\Windows",
            "System32",
            "taskkill.exe",
          ),
          ["/PID", String(child.pid), "/T", "/F"],
          { windowsHide: true, shell: false, stdio: "ignore" },
        );
        killer.on("error", () => child.kill());
      } else child.kill("SIGTERM");
    };
    const abort = () => stop("Consulta cancelada.");
    const timer = setTimeout(
      () =>
        stop(
          "La CLI tardó demasiado. Comprueba tu sesión, el modelo y los límites de uso.",
        ),
      timeoutMs,
    );
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve(value);
    };
    const receive = (chunk, stream) => {
      bytes += chunk.length;
      if (bytes > 10_000_000) {
        stop("La respuesta CLI supera el límite permitido.");
        return;
      }
      if (stream === "out") stdout += outDecoder.write(chunk);
      else stderr += errDecoder.write(chunk);
    };
    child.stdout.on("data", (chunk) => receive(chunk, "out"));
    child.stderr.on("data", (chunk) => receive(chunk, "err"));
    child.on("error", (error) =>
      finish(
        new Error(
          error.code === "ENOENT"
            ? "El ejecutable CLI ya no está disponible."
            : "No se pudo iniciar la CLI. Revisa su instalación y permisos.",
        ),
      ),
    );
    child.on("close", (code) => {
      stdout += outDecoder.end();
      stderr += errDecoder.end();
      if (reason) return finish(new Error(reason));
      if (code !== 0) {
        const diagnostic = stdout + "\n" + stderr;
        let message =
          /rate.?limit|quota|usage.?limit|credit|limit reached|exceeded/i.test(
            diagnostic,
          )
            ? "La cuenta CLI ha alcanzado su límite de uso. Revisa el cupo o elige otra conexión."
            : /auth|login|sign.?in|unauthorized|401/i.test(diagnostic)
              ? `La CLI requiere iniciar sesión. Ejecuta ${binary.name === "codex" ? "codex login" : "claude auth login"} en tu terminal.`
              : /unknown|unexpected argument|unrecognized|invalid option/i.test(
                    diagnostic,
                  )
                ? "La versión CLI no admite las opciones necesarias. Actualiza la CLI oficial."
                : `La CLI terminó con un error (${code}). Comprueba la sesión y el modelo en la terminal oficial.`;
        return finish(new Error(message));
      }
      finish(null, { stdout, stderr });
    });
    child.stdin.on("error", () => {});
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    child.stdin.end(input);
  });
}

async function inspectCLI(provider, customPath = "") {
  try {
    const binary = await resolveCLI(provider, customPath);
    const version = await runProcess(binary, ["--version"], {
      timeoutMs: 12000,
    });
    let authenticated = false;
    try {
      const response = await runProcess(
        binary,
        provider === "codex-cli"
          ? ["login", "status"]
          : ["auth", "status", "--json"],
        { timeoutMs: 12000 },
      );
      authenticated =
        provider === "codex-cli"
          ? /logged in|authenticated/i.test(response.stdout + response.stderr)
          : Boolean(JSON.parse(response.stdout).loggedIn);
    } catch {
      /* Detection never starts a login or spends inference quota. */
    }
    return {
      provider,
      installed: true,
      path: binary.path,
      version: version.stdout.trim().slice(0, 100),
      authenticated,
      message: authenticated
        ? "Sesión oficial disponible. El uso depende de tu cuenta y sus límites."
        : `Instalada. Inicia sesión con ${binary.name === "codex" ? "codex login" : "claude auth login"}.`,
    };
  } catch (error) {
    return {
      provider,
      installed: false,
      authenticated: false,
      message: error.message,
    };
  }
}

async function requestCLI(
  settings,
  system,
  prompt,
  { signal, timeoutMs = 180000, floorPlans = [], schema } = {},
) {
  const binary = await resolveCLI(settings.provider, settings.cliPath);
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "retech-ai-"));
  try {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    // Nested CLI sessions belong to this independent application invocation.
    delete env.CLAUDECODE;
    if (settings.provider === "codex-cli") {
      const output = path.join(directory, "response.json");
      const args = [
        "exec",
        "--ignore-user-config",
        "--ephemeral",
        "--sandbox",
        "read-only",
        "--skip-git-repo-check",
        "--color",
        "never",
        "-C",
        directory,
        "-c",
        'approval_policy="never"',
        "-c",
        'web_search="disabled"',
      ];
      for (const feature of [
        "shell_tool",
        "unified_exec",
        "hooks",
        "plugins",
        "apps",
        "multi_agent",
        "multi_agent_v2",
      ])
        args.push("--disable", feature);
      if (settings.model !== "default") args.push("--model", settings.model);
      if (schema) {
        const schemaFile = path.join(directory, "schema.json");
        await fs.writeFile(schemaFile, JSON.stringify(schema), { mode: 0o600 });
        args.push("--output-schema", schemaFile);
      }
      for (let index = 0; index < floorPlans.length; index++) {
        const image = floorPlans[index];
        const file = path.join(
          directory,
          `planta-${image.floor + 1}-${index}.${image.mimeType === "image/png" ? "png" : "jpg"}`,
        );
        await fs.writeFile(file, Buffer.from(image.data, "base64"), {
          mode: 0o600,
        });
        args.push("--image", file);
      }
      args.push("--output-last-message", output, "-");
      await runProcess(binary, args, {
        cwd: directory,
        env,
        signal,
        timeoutMs,
        input: `${system}\n\nNo ejecutes comandos ni accedas a archivos. Responde usando solamente los datos y las imágenes adjuntas.\n\n${floorPlans.map((image, index) => `Imagen ${index + 1}: planta ${image.floor + 1}, ${image.name}; referencia: ${image.reference}`).join("\n")}\n\n${prompt}`,
      });
      const stat = await fs.stat(output);
      if (stat.size > 1_000_000)
        throw new Error("La respuesta CLI supera el tamaño permitido.");
      return await fs.readFile(output, "utf8");
    }
    env.CLAUDE_CODE_SAFE_MODE = "1";
    const args = [
      "-p",
      "--output-format",
      "stream-json",
      "--verbose",
      "--input-format",
      "stream-json",
      "--tools",
      "",
      "--strict-mcp-config",
      "--mcp-config",
      '{"mcpServers":{}}',
      "--disable-slash-commands",
      "--no-chrome",
      "--permission-prompts",
      "none",
      "--no-session-persistence",
      "--permission-mode",
      "dontAsk",
      "--system-prompt",
      system,
    ];
    if (settings.model !== "default") args.push("--model", settings.model);
    if (schema) args.push("--json-schema", JSON.stringify(schema));
    const content = floorPlans.flatMap((image) => [
      {
        type: "text",
        text: `Plano: ${image.name}, planta ${image.floor + 1}, referencia: ${image.reference}`,
      },
      {
        type: "image",
        source: {
          type: "base64",
          media_type: image.mimeType,
          data: image.data,
        },
      },
    ]);
    content.push({ type: "text", text: prompt });
    const input =
      JSON.stringify({
        type: "user",
        session_id: "",
        parent_tool_use_id: null,
        message: { role: "user", content },
      }) + "\n";
    if (Buffer.byteLength(input, "utf8") > 9_800_000)
      throw new Error(
        "Los adjuntos superan el límite de entrada de Claude CLI. Reduce la resolución o el número de planos.",
      );
    const response = await runProcess(binary, args, {
      cwd: directory,
      env,
      signal,
      timeoutMs,
      input,
    });
    let result;
    try {
      const events = response.stdout
        .split(/\r?\n/)
        .filter((line) => line.trim())
        .flatMap((line) => {
          try {
            return [JSON.parse(line)];
          } catch {
            return [];
          }
        });
      result = events.filter((event) => event?.type === "result").at(-1);
      if (!result) throw new Error("Falta el resultado final de Claude CLI.");
    } catch {
      throw new Error("Claude CLI no devolvió una respuesta JSON compatible.");
    }
    if (result.is_error) {
      if (/limit|quota|credit/i.test(JSON.stringify(result)))
        throw new Error(
          "Claude ha alcanzado su límite de uso. Revisa el cupo de tu cuenta.",
        );
      throw new Error(
        "Claude CLI no pudo completar la consulta. Revisa tu sesión y el modelo.",
      );
    }
    return result.structured_output !== undefined
      ? JSON.stringify(result.structured_output)
      : String(result.result || "");
  } finally {
    // The target is exclusively the mkdtemp child created above, never a project path.
    if (
      path.dirname(directory) === os.tmpdir() &&
      path.basename(directory).startsWith("retech-ai-")
    )
      await fs.rm(directory, {
        recursive: true,
        force: true,
        maxRetries: 12,
        retryDelay: 200,
      });
  }
}

module.exports = { isCLI, resolveCLI, inspectCLI, requestCLI };
