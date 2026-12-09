import { spawn } from "node:child_process";
import { createServer } from "vite";
import electron from "electron";
await import("./build-electron.mjs");

let child;
const server = await createServer({
  server: { host: "127.0.0.1", port: 5173, strictPort: true },
});
await server.listen();
console.log("ReTech.IA: iniciando escritorio…");
const env = { ...process.env, RETECH_DEV_URL: "http://127.0.0.1:5173" };
delete env.ELECTRON_RUN_AS_NODE;
child = spawn(electron, ["."], { env, stdio: "inherit", windowsHide: true });
let stopping = false;
async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  if (child && child.exitCode === null) child.kill();
  await server.close();
  process.exitCode = code;
}
child.on("exit", (code) => void shutdown(code ?? 0));
child.on("error", (error) => {
  console.error(error.message);
  void shutdown(1);
});
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
