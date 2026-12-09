import { build } from "esbuild";
import './notices.mjs';
await build({
  entryPoints: ["electron/dependencies-entry.cjs"],
  outfile: "electron/dependencies.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  external: ["cpu-features", "*.node"],
  logLevel: "warning",
});
