import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "./offline.js";

const home = mkdtempSync(join(tmpdir(), "oa-pwa-"));
process.env.OPENAPPLY_HOME = home;

const {
  hkdfExtract, hkdfExpand, encryptPush, vapidPublicKey, pushEnabled, setPushEnabled,
  subscribePush, unsubscribePush, listSubscriptions, sendPush, pushStatus,
} = await import("../src/pwa.js");
const { startServer } = await import("../src/server/http.js");

/** A well-formed subscription: real P-256 and auth bytes, so encryption runs; the endpoint is never really reached. */
function fakeSub(endpoint: string) {
  const ua = createECDH("prime256v1");
  const p256dh = ua.generateKeys().toString("base64url");
  return { endpoint, keys: { p256dh, auth: randomBytes(16).toString("base64url") }, createdAt: "2026-01-01T00:00:00.000Z" };
}

const H = { "x-openapply": "1", "content-type": "application/json" };
let srv: Awaited<ReturnType<typeof startServer>>;
before(async () => { srv = await startServer(0); });
after(async () => { await srv.close(); });

const j = async (path: string, init?: RequestInit) => {
  const r = await fetch(srv.url + path, init);
  return { status: r.status, body: await r.json() as any };
};
const post = (path: string, body?: unknown) => j(path, { method: "POST", headers: H, body: body === undefined ? undefined : JSON.stringify(body) });

test("HKDF extract/expand match node:crypto's hkdfSync (RFC 5869)", () => {
  const salt = randomBytes(32), ikm = randomBytes(32), info = Buffer.from("WebPush: info\0");
  const expected = Buffer.from(hkdfSync("sha256", ikm, salt, info, 48));
  assert.deepEqual(hkdfExpand(hkdfExtract(salt, ikm), info, 48), expected);
});

test("VAPID: one keypair is made and kept; the public key is a 65-byte P-256 point", () => {
  const a = vapidPublicKey(), b = vapidPublicKey();
  assert.equal(a, b, "made once, then reused");
  const raw = Buffer.from(a, "base64url");
  assert.equal(raw.length, 65);
  assert.equal(raw[0], 4, "uncompressed point");
});

test("encryptPush: a real user agent can decrypt the record (RFC 8291 layout)", () => {
  const ua = createECDH("prime256v1");
  const uaPublic = ua.generateKeys();
  const auth = randomBytes(16);
  const sender = createECDH("prime256v1");
  sender.generateKeys();
  const senderPrivate = sender.getPrivateKey();
  const salt = randomBytes(16);
  const payload = "When I grow up, I want to be a watermelon";

  const sub = { keys: { p256dh: uaPublic.toString("base64url"), auth: auth.toString("base64url") } };
  const body = encryptPush(sub, payload, { salt, senderPrivate });

  // header = salt(16) || rs(4)=4096 || idlen(1)=65 || keyid(65)
  assert.deepEqual(body.subarray(0, 16), salt);
  assert.equal(body.readUInt32BE(16), 4096);
  assert.equal(body.readUInt8(20), 65);
  assert.deepEqual(body.subarray(21, 86), sender.getPublicKey());

  // Decrypt as the user agent would.
  const senderPublic = body.subarray(21, 86);
  const shared = ua.computeSecret(senderPublic);
  const ikm = hkdfExpand(hkdfExtract(auth, shared), Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, senderPublic]), 32);
  const prk = hkdfExtract(salt, ikm);
  const cek = hkdfExpand(prk, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdfExpand(prk, Buffer.from("Content-Encoding: nonce\0"), 12);
  const ct = body.subarray(86);
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  assert.equal(plain[plain.length - 1], 2, "the last-record delimiter");
  assert.equal(plain.subarray(0, plain.length - 1).toString(), payload);
});

test("push is off by default; the setting persists; subscribe/unsubscribe track one device", () => {
  assert.equal(pushEnabled(), false);
  assert.equal(setPushEnabled(true), true);
  assert.equal(pushEnabled(), true);
  assert.equal(pushStatus().enabled, true);

  const sub = fakeSub("https://push.example/phone");
  subscribePush(sub);
  subscribePush({ ...sub, keys: { ...sub.keys } }); // the same endpoint: refreshed, not added
  assert.equal(listSubscriptions().length, 1, "one endpoint is one device");
  assert.equal(unsubscribePush(sub.endpoint), 0);
  assert.equal(unsubscribePush("https://push.example/other"), 0, "removing a device that is not there changes nothing");

  setPushEnabled(false);
});

test("sendPush counts a delivered message and forgets a subscription the service says is gone (410)", async () => {
  subscribePush(fakeSub("https://push.example/gone"));
  const fetchImpl = (async (url: any) => new Response(null, { status: String(url).includes("gone") ? 410 : 201 })) as unknown as typeof fetch;
  const r = await sendPush({ body: "hi" }, fetchImpl);
  assert.equal(r.dropped, 1);
  assert.equal(r.sent + r.failed, 0);
  assert.equal(listSubscriptions().length, 0, "a 410 means the phone is gone: drop it");
});

test("the push API: state, the setting, subscribe/unsubscribe, and a test send", async () => {
  const st = await j("/api/push");
  assert.equal(st.status, 200);
  assert.equal(typeof st.body.publicKey, "string");
  assert.equal(typeof st.body.enabled, "boolean");
  assert.equal(st.body.subscriptions, 0);

  assert.equal((await j("/api/push", { method: "PUT", headers: H, body: JSON.stringify({ enabled: "yes" }) })).status, 400);
  const on = await j("/api/push", { method: "PUT", headers: H, body: JSON.stringify({ enabled: true }) });
  assert.equal(on.body.enabled, true);
  assert.equal((await j("/api/push", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: true }) })).status, 403);

  assert.equal((await post("/api/push/subscribe", { subscription: { endpoint: "x" } })).status, 400);
  const sub = fakeSub("https://push.example/phone");
  const ok = await post("/api/push/subscribe", { subscription: sub, label: "phone" });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.subscriptions, 1);
  assert.equal((await j("/api/push")).body.subscriptions, 1);

  // with no device subscribed, a test send reaches nobody and never touches the network
  assert.equal((await post("/api/push/unsubscribe", { endpoint: sub.endpoint })).body.subscriptions, 0);
  const t = await post("/api/push/test");
  assert.equal(t.status, 200);
  assert.equal(t.body.sent, 0);
  assert.equal((await post("/api/push/unsubscribe", {})).status, 400);

  setPushEnabled(false);
});
