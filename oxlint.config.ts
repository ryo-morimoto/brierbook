import cloudflare from "@cloudflare/oxlint-config";
import { defineConfig } from "oxlint";
import core from "ultracite/oxlint/core";
import react from "ultracite/oxlint/react";

// Ultracite's presets first, Cloudflare's last: on a conflict, Cloudflare's rule wins.
export default defineConfig({
  env: { ...core.env, ...cloudflare.env },
  extends: [core, react, cloudflare],
  ignorePatterns: [
    ...new Set([
      ...(core.ignorePatterns ?? []),
      ...(cloudflare.ignorePatterns ?? []),
      "**/dist/**",
      "**/.void/**",
      "**/.wrangler/**",
      "**/.cloudflare/**",
      "db/migrations/**",
    ]),
  ],
});
