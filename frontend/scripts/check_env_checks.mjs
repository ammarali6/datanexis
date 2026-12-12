import assert from "node:assert/strict";
import test from "node:test";

import { inspectEnvironment } from "./check_env.mjs";

function legacyJwt(role) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ role })}.signature`;
}

test("environment checker rejects secret-looking Supabase keys without echoing them", () => {
  const secret = "sb_secret_never_print_this_value";
  const result = inspectEnvironment({
    VITE_SUPABASE_URL: "https://example.supabase.co",
    VITE_SUPABASE_PUBLISHABLE_KEY: secret,
  });

  assert.equal(result.isSecret, true);
  assert.ok(result.issues[0]?.includes("STOP"));
  assert.equal(JSON.stringify(result).includes(secret), false);
});

test("environment checker accepts publishable keys and anon JWTs", () => {
  const common = {
    VITE_SUPABASE_URL: "https://example.supabase.co",
    VITE_API_BASE_URL: "",
    VITE_CAPTCHA_SITE_KEY: "",
  };
  assert.equal(
    inspectEnvironment({ ...common, VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_demo" }).issues.length,
    0,
  );
  assert.equal(
    inspectEnvironment({ ...common, VITE_SUPABASE_PUBLISHABLE_KEY: legacyJwt("anon") }).issues.length,
    0,
  );
});

test("environment checker rejects a service_role legacy JWT", () => {
  const secret = legacyJwt("service_role");
  const result = inspectEnvironment({
    VITE_SUPABASE_URL: "https://example.supabase.co",
    VITE_SUPABASE_PUBLISHABLE_KEY: secret,
  });
  assert.equal(result.isSecret, true);
  assert.equal(JSON.stringify(result).includes(secret), false);
});

test("environment checker reports missing Supabase configuration", () => {
  const result = inspectEnvironment({});
  assert.equal(result.status.VITE_SUPABASE_URL, "missing");
  assert.equal(result.status.VITE_SUPABASE_PUBLISHABLE_KEY, "missing");
  assert.ok(result.issues.some((issue) => issue.includes("Set both Supabase client values")));
});
