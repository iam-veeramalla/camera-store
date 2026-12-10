// Bundles src/client.js into public/app.js. The bundle holds no environment
// values (the backend's URL and key arrive from /api/config at runtime), so the
// output is committed and the deploy build needs no extra step.
import { build, context } from "esbuild";

const options = {
  entryPoints: ["src/client.js"],
  bundle: true,
  format: "esm",
  target: "es2022",
  outfile: "public/app.js",
  sourcemap: false
};

if (process.argv.includes("--watch")) {
  await (await context(options)).watch();
  console.log("esbuild watching src/client.js");
} else {
  await build(options);
  console.log("built public/app.js");
}
