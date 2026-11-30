import { defineConfig } from "vite";

// Served from /tile-ranger/, not the site root, so assets must be relative.
export default defineConfig({
  base: "./",
});
