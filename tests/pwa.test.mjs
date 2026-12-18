import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const web = path.join(root, "web");
const manifest = JSON.parse(readFileSync(path.join(web, "manifest.webmanifest"), "utf8"));
const mobileApp = JSON.parse(readFileSync(path.join(root, "mobile/app.json"), "utf8"));

test("manifest is installable and uses relative paths", () => {
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.scope, "./");
  assert.equal(manifest.display, "standalone");
  const sizes = manifest.icons.map((i) => i.sizes);
  assert.ok(sizes.includes("192x192") && sizes.includes("512x512"));
  for (const icon of manifest.icons) {
    assert.ok(!icon.src.startsWith("/"), "icon path must be relative: " + icon.src);
    assert.ok(existsSync(path.join(web, icon.src)), icon.src + " should exist");
  }
});

test("service worker precaches files that exist", () => {
  const sw = readFileSync(path.join(web, "sw.js"), "utf8");
  const list = sw
    .match(/const SHELL = \[([\s\S]*?)\]/)[1]
    .match(/"([^"]+)"/g)
    .map((s) => s.slice(1, -1));
  assert.ok(list.length >= 10);
  for (const p of list.filter((x) => x !== "./")) {
    assert.ok(existsSync(path.join(web, p)), p + " should exist in web/");
  }
});

test("index.html uses only relative local asset paths and zero external CDNs", () => {
  const html = readFileSync(path.join(web, "index.html"), "utf8");
  const refs = Array.from(html.matchAll(/(?:href|src)="([^"#]+)"/g)).map((m) => m[1]);
  for (const r of refs) {
    assert.ok(!r.startsWith("/"), r + " must be relative");
    assert.ok(!r.startsWith("http"), r + " must not depend on an external CDN");
  }
});

test("author credit appears only in the PWA and Expo manifests", () => {
  const credit = ["Made", "by", "Farbod", "Yekta."].join(" ");
  assert.ok(manifest.description.includes(credit), "web manifest must include credit");
  assert.ok(mobileApp.expo.description.includes(credit), "mobile app.json must include credit");

  const allowed = new Set(["web/manifest.webmanifest", "mobile/app.json", "tests/pwa.test.mjs", "web/js/pro-gate.js"]);
  const hits = [];
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === ".git" || name === "screenshots") continue;
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      if (/\.(png|jpg|jpeg|zip|ico)$/.test(name)) continue;
      const content = readFileSync(full, "utf8");
      if (/Farbod|Yekta/i.test(content)) {
        hits.push(path.relative(root, full).split(path.sep).join("/"));
      }
    }
  })(root);

  for (const h of hits) {
    assert.ok(allowed.has(h), "unexpected name reference in " + h);
  }
});
