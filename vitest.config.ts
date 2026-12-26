import { defineConfig } from "vitest/config";

// A local config stops vitest from walking up to one in a parent folder.
export default defineConfig({ test: { include: ["test/**/*.test.ts"] } });
