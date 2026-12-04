import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const base = fileURLToPath(new URL("../", import.meta.url));
const path = (...parts) => resolve(base, ...parts);
const read = (...parts) => readFile(path(...parts), "utf8");
const digest = (text) => createHash("sha256").update(text);
const flags = new Set(process.argv.slice(2));
const demo = flags.has("--demo");
const requireConfig = flags.has("--require-config");
const config = {
  url: (process.env.SINTONIA_SUPABASE_URL ?? "").trim(),
  key: (process.env.SINTONIA_SUPABASE_PUBLISHABLE_KEY ?? "").trim(),
  vapid: (process.env.SINTONIA_VAPID_PUBLIC_KEY ?? "").trim(),
  googleSignIn: process.env.SINTONIA_GOOGLE_SIGN_IN === "true",
};
const fonts = [
  ["dm-sans", "@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2"],
  ["fraunces", "@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2"],
];

function browserKey(key) {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
  try {
    const token = key.split(".");
    return token.length === 3 && JSON.parse(Buffer.from(token[1], "base64url")).role === "anon";
  } catch {
    return false;
  }
}

function cleanOrigin(value) {
  const url = new URL(value);
  const insecureLocal = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.protocol !== "https:" && !insecureLocal) throw new Error("Use HTTPS no endereço do Supabase.");
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new Error("Use somente a URL-base do Supabase.");
  }
  if (requireConfig && insecureLocal) throw new Error("O deploy requer um Supabase acessível via HTTPS.");
  return url.origin;
}

if (!demo) {
  if (requireConfig && (!config.url || !config.key || !config.vapid)) {
    throw new Error("Configure SINTONIA_SUPABASE_URL, SINTONIA_SUPABASE_PUBLISHABLE_KEY e SINTONIA_VAPID_PUBLIC_KEY.");
  }
  if (Boolean(config.url) !== Boolean(config.key)) throw new Error("Preencha a URL e a chave publicável juntas.");
  if (config.url) config.url = cleanOrigin(config.url);
  if (config.key && !browserKey(config.key)) {
    throw new Error("O navegador deve receber uma chave publishable ou anon do Supabase.");
  }
  if (config.vapid && !/^B[A-Za-z0-9_-]{86}$/.test(config.vapid)) throw new Error("Chave VAPID pública inválida.");
}

const result = await build({
  absWorkingDir: base, entryPoints: ["src/main.js"], bundle: true, write: false, minify: true,
  target: ["chrome111", "safari16.4", "firefox115"], platform: "browser", format: "iife",
  define: { DEMO_BUILD: String(demo), "process.env.NODE_ENV": '"production"' },
  legalComments: "inline",
});
const code = result.outputFiles[0].text;
const sourceHtml = await read("public", "index.html");
const sourceCss = await read("public", "styles.css");
const csp = (value) => '<meta http-equiv="Content-Security-Policy" content="' + value + '">';
const srcHash = (value) => "'sha256-" + digest(value).digest("base64") + "'";
const commonCsp = "default-src 'none'; base-uri 'none'; object-src 'none'; form-action 'none';";

if (demo) {
  const fontLicenses = await Promise.all(["dm-sans", "fraunces"].map((name) =>
    read("node_modules", "@fontsource-variable", name, "LICENSE")));
  let css = "/*\n" + fontLicenses.join("\n\n") + "\n*" + "/\n" + sourceCss;
  for (const [name, file] of fonts) {
    const bytes = await readFile(path("node_modules", file));
    css = css.replace("./fonts/" + name + ".woff2", "data:font/woff2;base64," + bytes.toString("base64"));
  }
  const script = code.replace(/<\/script/gi, "<\\/script");
  const icon = (await readFile(path("public", "icons", "icon-192.png"))).toString("base64");
  const policy = commonCsp + " img-src data:; font-src data:; script-src " +
    srcHash(script) + "; style-src " + srcHash(css) + ";";
  const html = sourceHtml
    .replace("<!-- APP_CSP -->", csp(policy))
    .replace('href="./icons/icon-192.png"', 'href="data:image/png;base64,' + icon + '"')
    .replace(/^\s*<link rel="(?:manifest|apple-touch-icon)"[^>]+>\n/gm, "\n")
    .replace('  <link rel="stylesheet" href="./styles.css">', () => "<style>" + css + "</style>")
    .replace(/^\s*<script defer src="\.\/(?:config|app)\.js"><\/script>\n/gm, "\n")
    .replace("</body>", () => "<script>" + script + "</script>\n</body>");
  const output = process.env.SINTONIA_DEMO_OUTPUT
    ? resolve(process.env.SINTONIA_DEMO_OUTPUT) : path("Sintonia-Demonstracao.html");
  await writeFile(output, html);
  console.log(output);
} else {
  const output = path("dist");
  await rm(output, { recursive: true, force: true });
  await cp(path("public"), output, { recursive: true });
  await mkdir(path(output, "fonts"), { recursive: true });
  for (const [name, file] of fonts) {
    await cp(path("node_modules", file), path(output, "fonts", name + ".woff2"));
  }
  for (const name of ["dm-sans", "fraunces"]) {
    await cp(path("node_modules", "@fontsource-variable", name, "LICENSE"), path(output, "fonts", name + "-LICENSE"));
  }
  const connect = config.url
    ? config.url + " " + config.url.replace(/^https:/, "wss:").replace(/^http:/, "ws:") : "'none'";
  const policy = commonCsp + " script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self';" +
    " manifest-src 'self'; worker-src 'self'; connect-src " + connect + ";";
  const configJs = "globalThis.SINTONIA_CONFIG = " + JSON.stringify(config) + ";\n";
  const sw = await read("public", "sw.js");
  const buildId = digest(code + sourceHtml + sourceCss + configJs + sw).digest("hex").slice(0, 16);
  await Promise.all([
    writeFile(path(output, "index.html"), sourceHtml.replace("<!-- APP_CSP -->", csp(policy))
      .replace('src="./app.js"', 'src="./app.js?v=' + buildId + '"')),
    writeFile(path(output, "config.js"), configJs),
    writeFile(path(output, "app.js"), code),
    writeFile(path(output, "sw.js"), sw.replaceAll("__BUILD_ID__", buildId)),
    writeFile(path(output, ".nojekyll"), ""),
  ]);
  console.log(output);
}
