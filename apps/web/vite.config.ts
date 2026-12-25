import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
export default defineConfig(({ mode }) => ({
  define: mode === "demo" ? { "import.meta.env.VITE_API_URL": '""' } : {},
  plugins: [react(), tailwind()],
  server: {
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:4000",
      "/ws": { target: "ws://127.0.0.1:4000", ws: true },
    },
  },
}));
