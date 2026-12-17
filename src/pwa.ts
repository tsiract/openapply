import { createCipheriv, createECDH, createHmac, createPrivateKey, generateKeyPairSync, randomBytes, sign as cryptoSign } from "node:crypto";
import { kvGetJson, kvSetJson } from "./db.js";
import { fileConfig, saveFileConfig } from "./ask.js";

/**
 * Web Push for the phone PWA. When a run stops and needs the user — a CAPTCHA to clear, a form to review — the
 * local server tells the user's phone, so they can open the dashboard from anywhere on their Tailnet, no third-party
 * service and no account. VAPID identifies the server; every message is RFC 8291 (aes128gcm) encrypted to the
 * subscription. Off unless the user turns it on in Settings. The phone must reach the dashboard over https
 * (tailscale serve), because a browser only allows a service worker and push in a secure context.
 */

// ---- VAPID: this server's identity, made once and kept ----

interface StoredVapid { publicKey: string; jwk: { kty: string; crv: string; x: string; y: string; d: string } }
const VAPID_KEY = "push: vapid";

const fromB64u = (s: string): Buffer => Buffer.from(s, "base64url");
const b64u = (b: Buffer): string => b.toString("base64url");

function loadOrCreateVapid(): StoredVapid {
  const existing = kvGetJson<StoredVapid>(VAPID_KEY);
  if (existing?.publicKey && existing.jwk?.d) return existing;
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pub = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const priv = privateKey.export({ format: "jwk" }) as { x: string; y: string; d: string };
  // The browser wants the raw uncompressed point (0x04 || x || y), base64url, as applicationServerKey.
  const raw = Buffer.concat([Buffer.from([4]), fromB64u(pub.x), fromB64u(pub.y)]);
  const stored: StoredVapid = { publicKey: b64u(raw), jwk: { kty: "EC", crv: "P-256", x: pub.x, y: pub.y, d: priv.d } };
  kvSetJson(VAPID_KEY, stored);
  return stored;
}

/** The applicationServerKey the phone passes to pushManager.subscribe. Creates the keypair on first call. */
export const vapidPublicKey = (): string => loadOrCreateVapid().publicKey;

// ---- the setting (ask.json pushEnabled / pushSubject) ----

/** Whether the user asked to be pushed to. Off unless they turn it on in Settings. */
export const pushEnabled = (): boolean => fileConfig().pushEnabled === true;
export function setPushEnabled(on: boolean): boolean {
  saveFileConfig({ pushEnabled: on });
  return pushEnabled();
}
/** The VAPID contact (sub claim). A mailto: is the safest; the user may set their own in ask.json. */
export const pushSubject = (): string => {
  const s = fileConfig().pushSubject;
  return typeof s === "string" && /^(mailto:|https?:)/.test(s) ? s : "mailto:openapply@localhost";
};

// ---- subscriptions: the phones that said yes ----

export interface PushSubscriptionRecord {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  createdAt: string;
  label?: string;
}
const SUBS_KEY = "push: subs";

export const listSubscriptions = (): PushSubscriptionRecord[] => kvGetJson<PushSubscriptionRecord[]>(SUBS_KEY) ?? [];
const saveSubscriptions = (subs: PushSubscriptionRecord[]): void => kvSetJson(SUBS_KEY, subs);

/** Remember (or refresh) one phone's subscription. Same endpoint: keep the row, update its keys. */
export function subscribePush(sub: PushSubscriptionRecord): PushSubscriptionRecord {
  const subs = listSubscriptions();
  const i = subs.findIndex(s => s.endpoint === sub.endpoint);
  const rec: PushSubscriptionRecord = { endpoint: sub.endpoint, keys: sub.keys, createdAt: sub.createdAt, ...(sub.label ? { label: sub.label } : {}) };
  if (i >= 0) subs[i] = { ...rec, createdAt: subs[i].createdAt }; else subs.push(rec);
  saveSubscriptions(subs);
  return rec;
}

export function unsubscribePush(endpoint: string): number {
  const subs = listSubscriptions();
  const kept = subs.filter(s => s.endpoint !== endpoint);
  if (kept.length !== subs.length) saveSubscriptions(kept);
  return kept.length;
}

// ---- RFC 8291 (aes128gcm) encryption ----

const EMPTY = Buffer.alloc(0);
/** HKDF-Extract = HMAC-SHA256(salt, ikm) (RFC 5869). Exported so the tests can pin it to node:crypto's hkdfSync. */
export const hkdfExtract = (salt: Buffer, ikm: Buffer): Buffer => createHmac("sha256", salt).update(ikm).digest();
/** HKDF-Expand(prk, info, len) (RFC 5869). */
export function hkdfExpand(prk: Buffer, info: Buffer, len: number): Buffer {
  let out = EMPTY, t = EMPTY, counter = 1;
  while (out.length < len) {
    t = createHmac("sha256", prk).update(Buffer.concat([t, info, Buffer.from([counter])])).digest();
    out = Buffer.concat([out, t]);
    counter++;
  }
  return out.subarray(0, len);
}

const RECORD_SIZE = 4096;

/**
 * Encrypt one message for one subscription, per RFC 8291 with the aes128gcm content encoding and a single record.
 * The salt and the sender's ephemeral key may be given (tests); otherwise they are fresh each call.
 */
export function encryptPush(
  sub: Pick<PushSubscriptionRecord, "keys">,
  payload: Buffer | string,
  opts: { salt?: Buffer; senderPrivate?: Buffer } = {},
): Buffer {
  const uaPublic = fromB64u(sub.keys.p256dh);
  const authSecret = fromB64u(sub.keys.auth);
  const ecdh = createECDH("prime256v1");
  if (opts.senderPrivate) ecdh.setPrivateKey(opts.senderPrivate); else ecdh.generateKeys();
  const senderPublic = ecdh.getPublicKey(); // 65 bytes, uncompressed
  const sharedSecret = ecdh.computeSecret(uaPublic);

  // IKM = HKDF(auth_secret, ecdh_secret, "WebPush: info" || 0x00 || ua_public || sender_public, 32)
  const ikm = hkdfExpand(hkdfExtract(authSecret, sharedSecret), Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, senderPublic]), 32);
  const salt = opts.salt ?? randomBytes(16);
  const prk = hkdfExtract(salt, ikm);
  const cek = hkdfExpand(prk, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdfExpand(prk, Buffer.from("Content-Encoding: nonce\0"), 12);

  // A single record: the payload, then the last-record padding delimiter 0x02.
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(Buffer.concat([body, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);

  const header = Buffer.alloc(5);
  header.writeUInt32BE(RECORD_SIZE, 0);
  header.writeUInt8(senderPublic.length, 4);
  return Buffer.concat([salt, header, senderPublic, ciphertext]);
}

// ---- the VAPID Authorization header ----

function vapidHeader(endpoint: string): string {
  const { publicKey, jwk } = loadOrCreateVapid();
  const header = b64u(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = b64u(Buffer.from(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: pushSubject(),
  })));
  const signing = Buffer.from(`${header}.${payload}`);
  const key = createPrivateKey({ key: jwk as unknown as object, format: "jwk" });
  const signature = cryptoSign("sha256", signing, { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${header}.${payload}.${b64u(signature)}, k=${publicKey}`;
}

// ---- sending ----

export interface PushNote { title?: string; body: string; url?: string; tag?: string }
/** What sendPush did: sent, and subscriptions dropped because the phone is gone (404/410). */
export interface PushResult { sent: number; dropped: number; failed: number }

/**
 * Send one note to every subscribed phone. A subscription the push service says is gone (404/410) is forgotten.
 * Never throws: a push is a courtesy, and a run must not fail because a phone is offline.
 */
export async function sendPush(note: PushNote, fetchImpl: typeof fetch = fetch): Promise<PushResult> {
  const subs = listSubscriptions();
  const result: PushResult = { sent: 0, dropped: 0, failed: 0 };
  if (!subs.length) return result;
  const body = JSON.stringify({ title: note.title ?? "OpenApply", body: note.body, url: note.url ?? "/", tag: note.tag });
  for (const sub of [...subs]) {
    try {
      const r = await fetchImpl(sub.endpoint, {
        method: "POST",
        headers: {
          "content-encoding": "aes128gcm",
          "content-type": "application/octet-stream",
          "ttl": "2419200",
          "authorization": vapidHeader(sub.endpoint),
        },
        body: new Uint8Array(encryptPush(sub, body)),
        signal: AbortSignal.timeout(10_000),
      });
      if (r.status === 404 || r.status === 410) { unsubscribePush(sub.endpoint); result.dropped++; }
      else if (r.ok) result.sent++;
      else result.failed++;
    } catch { result.failed++; }
  }
  return result;
}

/**
 * Tell the user's phone a run needs them — a challenge to clear, a form to review. Fire-and-forget: it does nothing
 * unless the user turned push on, and any failure is swallowed.
 */
export function notifyUser(note: PushNote): void {
  if (!pushEnabled() || !listSubscriptions().length) return;
  sendPush(note).catch(() => { /* the dashboard still shows it when they next open it */ });
}

/** The state the Settings page shows: whether push is on, the public key the phone needs, and how many phones. */
export function pushStatus(): { enabled: boolean; publicKey: string; subscriptions: number; subject: string } {
  return { enabled: pushEnabled(), publicKey: vapidPublicKey(), subscriptions: listSubscriptions().length, subject: pushSubject() };
}
