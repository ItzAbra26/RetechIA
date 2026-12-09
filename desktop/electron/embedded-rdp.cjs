"use strict";
const path = require("node:path");
const { spawn } = require("node:child_process");
const { StringDecoder } = require("node:string_decoder");
class EmbeddedRDP {
  constructor(
    operations,
    screen,
    helperPath = path.join(__dirname, "rdp-host.ps1"),
  ) {
    this.ops = operations;
    this.screen = screen;
    this.helperPath = helperPath;
    this.child = null;
    this.profileId = null;
  }
  async start(id, input) {
    if (process.platform !== "win32")
      throw new Error(
        "El escritorio integrado requiere Windows 10 o posterior.",
      );
    if (
      !input ||
      typeof input.username !== "string" ||
      input.username.length > 150 ||
      /[\0\r\n]/.test(input.username) ||
      typeof input.password !== "string" ||
      input.password.length > 4096
    )
      throw new Error("Revisa el usuario y la contraseña de sesión RDP.");
    const profile = await this.ops.profile(id),
      window = this.ops.window();
    if (!window || window.isDestroyed())
      throw new Error("La ventana de la aplicación no está disponible.");
    await this.stop();
    const exe = path.join(
      process.env.SystemRoot || "C:\\Windows",
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    );
    const child = spawn(
      exe,
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-STA",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        this.helperPath,
      ],
      { shell: false, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
    );
    this.child = child;
    this.profileId = id;
    const decoder = new StringDecoder("utf8");
    let pending = "",
      errorOutput = "";
    const startup = new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        error ? reject(error) : resolve(true);
      };
      const timer = setTimeout(() => {
        child.kill();
        finish(new Error("El control RDP tardó demasiado en iniciar."));
      }, 20000);
      child.stdout.on("data", (bytes) => {
        pending += decoder.write(bytes);
        if (pending.length > 100000) {
          child.kill();
          return finish(new Error("Respuesta RDP no válida."));
        }
        let newline;
        while ((newline = pending.indexOf("\n")) >= 0) {
          const line = pending.slice(0, newline).trim();
          pending = pending.slice(newline + 1);
          try {
            const event = JSON.parse(line);
            if (event.type === "ready") finish();
            else if (event.type === "error") finish(new Error(event.message));
            this.ops.emit({
              type: "rdp",
              profileId: id,
              state: event.state,
              message: event.message,
            });
          } catch {}
        }
      });
      child.stderr.on("data", (data) => {
        errorOutput += data.toString("utf8");
        if (errorOutput.length > 20000) child.kill();
      });
      child.once("error", () =>
        finish(new Error("No se pudo abrir el auxiliar RDP de Windows.")),
      );
      child.once("close", (code) => {
        if (this.child === child) {
          this.child = null;
          this.profileId = null;
        }
        finish(new Error("El control RDP no pudo iniciarse en este Windows."));
        this.ops.emit({
          type: "rdp",
          profileId: id,
          state: 0,
          message:
            code === 0 ? "Escritorio cerrado" : "El control RDP se ha cerrado",
        });
      });
    });
    child.stdin.on("error", () => {});
    const handle = window.getNativeWindowHandle(),
      parent = (
        handle.length >= 8
          ? handle.readBigUInt64LE()
          : BigInt(handle.readUInt32LE())
      ).toString();
    child.stdin.write(
      JSON.stringify({
        parent,
        host: profile.host,
        port: profile.rdpPort,
        username: input.username,
        password: input.password,
        clipboard: input.clipboard === true,
      }) + "\n",
    );
    try {
      await startup;
      await this.ops.audit(id, "Escritorio RDP integrado iniciado");
      return true;
    } catch (error) {
      if (this.child === child) await this.stop();
      throw error;
    }
  }
  bounds(input) {
    if (!this.child) return;
    const window = this.ops.window();
    if (!window || window.isDestroyed()) return;
    const content = window.getContentBounds(),
      zoom = window.webContents.getZoomFactor();
    if (
      !input ||
      ["x", "y", "width", "height"].some((k) => !Number.isFinite(input[k])) ||
      input.width < 0 ||
      input.height < 0
    )
      throw new Error("Dimensiones RDP no válidas.");
    const scale = this.screen.getDisplayMatching(content).scaleFactor * zoom;
    const visible =
      input.visible !== false &&
      input.x >= 0 &&
      input.y >= 0 &&
      (input.x + input.width) * zoom <= content.width + 2 &&
      (input.y + input.height) * zoom <= content.height + 2;
    this.child.stdin.write(
      JSON.stringify({
        action: "bounds",
        x: Math.round(Math.max(0, input.x) * scale),
        y: Math.round(Math.max(0, input.y) * scale),
        width: Math.max(1, Math.min(16000, Math.round(input.width * scale))),
        height: Math.max(1, Math.min(16000, Math.round(input.height * scale))),
        visible,
      }) + "\n",
    );
  }
  async stop() {
    const child = this.child;
    if (!child) return;
    this.child = null;
    this.profileId = null;
    try {
      child.stdin.end(JSON.stringify({ action: "close" }) + "\n");
    } catch {}
    await new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        child.kill();
        finish();
      }, 2000);
      child.once("close", finish);
      if (child.exitCode !== null) finish();
    });
  }
}
module.exports = { EmbeddedRDP };
