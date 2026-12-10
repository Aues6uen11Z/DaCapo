import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import wails from "@wailsio/runtime/plugins/vite";
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), viteSingleFile(), wails("./bindings")],
  // `wails3 dev` passes the port it expects; a bare `npm run dev` keeps the old default.
  server: {
    host: "127.0.0.1",
    port: Number(process.env.WAILS_VITE_PORT) || 33204,
    strictPort: true,
    proxy: { "/api": { target: "http://127.0.0.1:48596", changeOrigin: true, ws: true } },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
    },
  },
});
