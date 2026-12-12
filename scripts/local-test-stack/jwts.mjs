/**
 * TEST ONLY — local test-stack JWTs (fixed secret, expires in ~30 days).
 * Usage: node scripts/local-test-stack/jwts.mjs          → all tokens as JSON
 *        node scripts/local-test-stack/jwts.mjs service  → single token
 */
import crypto from "node:crypto";

import { fileURLToPath } from "node:url";
import path from "node:path";

const SECRET = "local-projects-test-secret-0123456789abcdef";

const USERS = {
  leo: "00000000-0000-0000-0000-0000000000a1",
  pierre: "00000000-0000-0000-0000-0000000000a2",
  third: "00000000-0000-0000-0000-0000000000a3",
};

function sign(claims) {
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64url");
  const header = b64({ alg: "HS256", typ: "JWT" });
  const payload = b64({
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30,
    ...claims,
  });
  const sig = crypto.createHmac("sha256", SECRET).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${sig}`;
}

export const tokens = {
  service: sign({ role: "service_role" }),
  visitor: sign({ role: "anon" }),
  leo: sign({ sub: USERS.leo, role: "authenticated" }),
  pierre: sign({ sub: USERS.pierre, role: "authenticated" }),
  third: sign({ sub: USERS.third, role: "authenticated" }),
};

const invokedDirectly =
  process.argv[1] && path.basename(fileURLToPath(import.meta.url)) === path.basename(process.argv[1]);

if (invokedDirectly) {
  const pick = process.argv[2];
  if (pick) console.log(tokens[pick]);
  else console.log(JSON.stringify(tokens, null, 2));
}
