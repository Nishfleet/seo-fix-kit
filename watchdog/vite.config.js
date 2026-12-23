import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

/** @description Builds the watchdog Worker with the root project's installed tools (no install of its own). */
export default defineConfig({ plugins: [cloudflare()] });
