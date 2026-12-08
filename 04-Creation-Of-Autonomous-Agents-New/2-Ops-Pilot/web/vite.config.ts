import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolveDeploymentBase } from "./src/deployment-base.js";

export default defineConfig({
  base: resolveDeploymentBase(process.env.GITHUB_REPOSITORY),
  plugins: [react()],
});
