import { cp, mkdir } from "node:fs/promises";
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  base: "./",
  worker: {format:'es'},
  plugins: [
    {
      name: "bundled-pdf-assets",
      async configResolved(config) {
        const target = path.join(config.root, "public", "pdf-assets");
        await mkdir(target, { recursive: true });
        for (const directory of ["cmaps", "standard_fonts", "wasm"]) {
          await cp(
            path.join(config.root, "node_modules", "pdfjs-dist", directory),
            path.join(target, directory),
            { recursive: true },
          );
        }
      },
    },
    react(),
    {
      name: "development-csp",
      apply: "serve",
      // React Refresh injects a module preamble only in development.
      transformIndexHtml: (html) =>
        html.replace(
          "script-src 'self' 'wasm-unsafe-eval';",
          "script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline';",
        ),
    },
  ],
  server: { port: 5173, strictPort: true },
  build: {
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks: {
          "three-runtime": ["three", "@react-three/fiber", "@react-three/drei"],
        },
      },
    },
  },
});
