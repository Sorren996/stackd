import esbuild from "esbuild";
import path from "node:path";
await esbuild.build({
  entryPoints: [".probe/graphprobe.jsx"],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: ".probe/graphprobe.mjs",
  jsx: "automatic",
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = createRequire(import.meta.url);' },
  external: ["recharts", "react", "react-dom", "react-dom/server", "@tanstack/react-query"],
  alias: { "@": path.resolve("src") },
  define: {
    "process.env.NODE_ENV": '"development"',
    "import.meta.env.DEV": "true",
    "import.meta.env.VITE_BASE44_APP_ID": '"x"',
    "import.meta.env.VITE_BASE44_FUNCTIONS_VERSION": '"1"',
    "import.meta.env.VITE_BASE44_APP_BASE_URL": '"http://localhost"',
  },
  loader: { ".css": "empty" },
  plugins: [
    {
      name: "stub-sdk",
      setup(b) {
        b.onResolve({ filter: /base44Client$/ }, () => ({ path: path.resolve(".probe/stub.js") }));
      },
    },
  ],
});