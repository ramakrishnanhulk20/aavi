import { setDefaultResultOrder } from "node:dns";

// Some hosts resolve IPv6 first and then time out against city servers.
setDefaultResultOrder("ipv4first");

export class EnvError extends Error {
  readonly variable: string;
  constructor(variable: string, problem: "missing" | "malformed") {
    super(`Environment variable ${variable} is ${problem}`);
    this.name = "EnvError";
    this.variable = variable;
  }
}

function read(name: string): string | undefined {
  const value = process.env[name];
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

// The URL parser's own error text can echo its input, so it is caught and dropped.
function checkedUrl(name: string, protocols: readonly string[]): string {
  const value = read(name);
  if (value === undefined) throw new EnvError(name, "missing");
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new EnvError(name, "malformed");
  }
  if (!protocols.includes(parsed.protocol) || parsed.hostname === "") {
    throw new EnvError(name, "malformed");
  }
  return value;
}

export function databaseUrl(): string {
  return checkedUrl("DATABASE_URL", ["postgres:", "postgresql:"]);
}

export function kvRestApiUrl(): string {
  return checkedUrl("KV_REST_API_URL", ["https:"]);
}

export function kvRestApiToken(): string {
  const value = read("KV_REST_API_TOKEN");
  if (value === undefined) throw new EnvError("KV_REST_API_TOKEN", "missing");
  if (/\s/.test(value)) throw new EnvError("KV_REST_API_TOKEN", "malformed");
  return value;
}

export function socrataAppToken(): string | undefined {
  return read("SOCRATA_APP_TOKEN");
}
