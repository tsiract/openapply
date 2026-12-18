import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "./offline.js";

const home = mkdtempSync(join(tmpdir(), "oa-tls-home-"));
process.env.OPENAPPLY_HOME = home;
const { startServer } = await import("../src/server/http.js");

const uiDir = mkdtempSync(join(tmpdir(), "oa-tls-ui-"));
writeFileSync(join(uiDir, "index.html"), "<h1>hi</h1>");

/** A throwaway self-signed cert, or undefined when openssl is not installed. */
function selfSigned(): { cert: string; key: string } | undefined {
  const dir = mkdtempSync(join(tmpdir(), "oa-tls-cert-"));
  const cert = join(dir, "localhost.crt");
  const key = join(dir, "localhost.key");
  try {
    execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
  } catch { return undefined; }
  return existsSync(cert) && existsSync(key) ? { cert, key } : undefined;
}

/** GET / over https, accepting the self-signed cert (we only check the server speaks TLS). */
const get = (port: number) => new Promise<{ status: number; body: string }>((ok, fail) => {
  const req = httpsRequest({ host: "127.0.0.1", port, path: "/", method: "GET", rejectUnauthorized: false }, res => {
    let b = ""; res.on("data", c => b += c); res.on("end", () => ok({ status: res.statusCode ?? 0, body: b }));
  });
  req.on("error", fail); req.end();
});

test("serves https when OPENAPPLY_TLS_CERT and OPENAPPLY_TLS_KEY are set", async t => {
  const files = selfSigned();
  if (!files) { t.skip("openssl not installed"); return; }
  const prev = { cert: process.env.OPENAPPLY_TLS_CERT, key: process.env.OPENAPPLY_TLS_KEY };
  process.env.OPENAPPLY_TLS_CERT = files.cert;
  process.env.OPENAPPLY_TLS_KEY = files.key;
  let srv: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    srv = await startServer(0, { uiDir });
    assert.match(srv.url, /^https:\/\/127\.0\.0\.1:\d+$/);
    const r = await get(srv.port);
    assert.equal(r.status, 200);
    assert.match(r.body, /<h1>hi<\/h1>/);
  } finally {
    await srv?.close();
    if (prev.cert === undefined) delete process.env.OPENAPPLY_TLS_CERT; else process.env.OPENAPPLY_TLS_CERT = prev.cert;
    if (prev.key === undefined) delete process.env.OPENAPPLY_TLS_KEY; else process.env.OPENAPPLY_TLS_KEY = prev.key;
  }
});

test("serves plain http when no TLS cert is set", async () => {
  const srv = await startServer(0, { uiDir });
  try { assert.match(srv.url, /^http:\/\/127\.0\.0\.1:\d+$/); } finally { await srv.close(); }
});
