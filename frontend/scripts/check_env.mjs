import { pathToFileURL } from "node:url";
import { loadEnv } from "vite";

const URL_NAME = "VITE_SUPABASE_URL";
const KEY_NAME = "VITE_SUPABASE_PUBLISHABLE_KEY";
const OPTIONAL_NAMES = ["VITE_API_BASE_URL", "VITE_CAPTCHA_SITE_KEY"];

function decodeJwtPayload(value) {
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

export function inspectEnvironment(env) {
  const status = Object.fromEntries(
    [URL_NAME, KEY_NAME, ...OPTIONAL_NAMES].map((name) => [
      name,
      typeof env[name] === "string" && env[name].trim() ? "set" : "missing",
    ]),
  );
  const issues = [];
  const url = env[URL_NAME]?.trim() ?? "";
  const key = env[KEY_NAME]?.trim() ?? "";
  const jwtPayload = key.startsWith("eyJ") ? decodeJwtPayload(key) : null;
  const isSecret = key.startsWith("sb_secret_") || jwtPayload?.role === "service_role";

  if (isSecret) {
    issues.push("STOP: the configured Supabase key appears to be privileged. Use only a publishable key or legacy anon key.");
  } else if (key && !key.startsWith("sb_publishable_") && jwtPayload?.role !== "anon") {
    issues.push("VITE_SUPABASE_PUBLISHABLE_KEY must be sb_publishable_… or a legacy anon JWT.");
  }

  if (url && !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)) {
    issues.push("VITE_SUPABASE_URL must look like https://<project-ref>.supabase.co.");
  }
  if (!url || !key) {
    issues.push("Set both Supabase client values in frontend/.env.local before real sign-up can work.");
  }

  return { status, issues, isSecret };
}

function run() {
  // Use Vite's env loader so this check follows the same .env.local loading
  // rules as the application. Never print values, even on validation errors.
  const env = loadEnv("development", process.cwd(), "VITE_");
  const result = inspectEnvironment(env);
  for (const [name, value] of Object.entries(result.status)) {
    process.stdout.write(`${name}: ${value}\n`);
  }
  for (const issue of result.issues) {
    process.stderr.write(`${issue}\n`);
  }
  if (result.isSecret || result.issues.length > 0) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run();
}
