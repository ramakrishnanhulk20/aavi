// Covers storeSettings against the real pg ConnectionParameters, with no mock.
// It does not open a connection, and it does not cover the four clients that use storeSettings
// (see the scan test) or the property over every PG variable pg reads.
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const pg = require("pg") as {
  Client: new (config: Record<string, unknown>) => {
    binary: boolean;
    connectionParameters: Record<string, unknown> & { password: unknown };
  };
};

type Settings = Record<string, unknown>;
type StoreSettings = (text: string | undefined, variable: string) => Settings;

async function load(): Promise<StoreSettings> {
  const mod = (await import("../db/storeSettings.mjs")) as { storeSettings: StoreSettings };
  return mod.storeSettings;
}

const URL_TEXT = "postgres://reader:fake-secret@db.example.com:5432/store";
const VARIABLE = "DATABASE_URL";

const realEnv = process.env;

beforeEach(() => {
  const clean: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(realEnv)) {
    if (!key.toUpperCase().startsWith("PG")) clean[key] = value;
  }
  process.env = clean as NodeJS.ProcessEnv;
});

afterEach(() => {
  process.env = realEnv;
});

describe("storeSettings with PG variables set", () => {
  it("lets none of them reach the client", async () => {
    const storeSettings = await load();
    Object.assign(process.env, {
      PGHOST: "other-host.example.net",
      PGPORT: "6543",
      PGUSER: "other-user",
      PGPASSWORD: "other-password",
      PGDATABASE: "other-db",
      PGAPPNAME: "other-app",
      PGCLIENT_ENCODING: "LATIN1",
      PGREPLICATION: "true",
      PGSSLNEGOTIATION: "direct",
      PGSSLMODE: "disable",
      PGCONNECT_TIMEOUT: "99",
    });
    const params = new pg.Client(storeSettings(URL_TEXT, VARIABLE)).connectionParameters;
    expect(params.host).toBe("db.example.com");
    expect(params.port).toBe(5432);
    expect(params.user).toBe("reader");
    expect(params.password).toBe("fake-secret");
    expect(params.database).toBe("store");
    expect(params.application_name).toBe("aavi");
    expect(params.client_encoding).toBe("UTF8");
    expect(params.replication).toBe("false");
    expect(params.sslnegotiation).toBe("postgres");
    expect(params.ssl).toEqual({ rejectUnauthorized: true });
    expect(params.connect_timeout).not.toBe("99");
    expect(params.connect_timeout).not.toBe(0);
    expect(params.options).toBeUndefined();
  });

  it("refuses to start when PGOPTIONS is not empty, naming only PGOPTIONS", async () => {
    const storeSettings = await load();
    const value = "-c search_path=hidden_value_42";
    process.env.PGOPTIONS = value;
    let message = "";
    try {
      storeSettings(URL_TEXT, VARIABLE);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("PGOPTIONS");
    expect(message).not.toContain(value);
    expect(message).not.toContain("hidden_value_42");
    expect(message).not.toContain("fake-secret");
    expect(message).not.toContain("db.example.com");
  });

  it("gives binary false when PGBINARY is true", async () => {
    const storeSettings = await load();
    process.env.PGBINARY = "true";
    expect(new pg.Client(storeSettings(URL_TEXT, VARIABLE)).binary).toBe(false);
  });
});

describe("storeSettings on the URL", () => {
  const refused = [
    ["ssl=no-verify", `${URL_TEXT}?ssl=no-verify`],
    ["ssl=0", `${URL_TEXT}?ssl=0`],
    ["host=", `${URL_TEXT}?host=`],
    ["another query", `${URL_TEXT}?application_name=x`],
    ["sslmode=verify-full with an extra parameter", `${URL_TEXT}?sslmode=verify-full&ssl=0`],
  ] as const;

  for (const [label, text] of refused) {
    it(`refuses ${label} and prints no part of the URL`, async () => {
      const storeSettings = await load();
      let message = "";
      try {
        storeSettings(text, VARIABLE);
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toContain(VARIABLE);
      for (const part of ["reader", "fake-secret", "db.example.com", "store", "no-verify", "application_name"]) {
        expect(message).not.toContain(part);
      }
    });
  }

  it("gives port 5432 when the URL has none", async () => {
    const storeSettings = await load();
    const settings = storeSettings("postgres://reader:fake-secret@db.example.com/store", VARIABLE);
    expect(settings.port).toBe(5432);
  });

  it("accepts sslmode=verify-full with a strict ssl object", async () => {
    const storeSettings = await load();
    const settings = storeSettings(`${URL_TEXT}?sslmode=verify-full`, VARIABLE);
    expect(settings.ssl).toEqual({ rejectUnauthorized: true });
  });

  it("accepts a URL with no query with a strict ssl object", async () => {
    const storeSettings = await load();
    expect(storeSettings(URL_TEXT, VARIABLE).ssl).toEqual({ rejectUnauthorized: true });
  });

  it("accepts the postgresql scheme", async () => {
    const storeSettings = await load();
    const settings = storeSettings("postgresql://reader:fake-secret@db.example.com:5432/store", VARIABLE);
    expect(settings.host).toBe("db.example.com");
  });

  it("percent-decodes user, password and database", async () => {
    const storeSettings = await load();
    const settings = storeSettings("postgres://re%40der:fake%2Fsecret@db.example.com/st%20ore", VARIABLE);
    expect(settings.user).toBe("re@der");
    expect(settings.password).toBe("fake/secret");
    expect(settings.database).toBe("st ore");
  });

  const incomplete = [
    ["an empty user", "postgres://:fake-secret@db.example.com:5432/store"],
    ["an empty password", "postgres://reader:@db.example.com:5432/store"],
    ["an empty database", "postgres://reader:fake-secret@db.example.com:5432/"],
    ["no database", "postgres://reader:fake-secret@db.example.com:5432"],
    ["the mysql scheme", "mysql://reader:fake-secret@db.example.com:5432/store"],
    ["the http scheme", "http://reader:fake-secret@db.example.com:5432/store"],
  ] as const;

  for (const [label, text] of incomplete) {
    it(`refuses ${label} and prints no part of the URL`, async () => {
      const storeSettings = await load();
      let message = "";
      try {
        storeSettings(text, VARIABLE);
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toContain(VARIABLE);
      for (const part of ["reader", "fake-secret", "db.example.com", "store"]) {
        expect(message).not.toContain(part);
      }
    });
  }
});
