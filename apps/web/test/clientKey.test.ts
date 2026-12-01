// Does not cover: how the real platform helper fills in the address, or how routes use the key.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@vercel/functions", () => ({ ipAddress: vi.fn() }));

import { ipAddress } from "@vercel/functions";
import { clientKey } from "../src/clientKey";

const platform = vi.mocked(ipAddress);

function keyFor(address: string | undefined, headers: Record<string, string> = {}): string | null {
  platform.mockReturnValue(address);
  return clientKey(new Request("https://aavi.test/api/lookup", { headers }));
}

beforeEach(() => {
  platform.mockReset();
});

describe("clientKey", () => {
  it("keeps an IPv4 address as it is", () => {
    expect(keyFor("203.0.113.7")).toBe("203.0.113.7");
  });

  it("folds an IPv4-mapped IPv6 address to its IPv4 form", () => {
    expect(keyFor("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(keyFor("::ffff:cb00:7107")).toBe("203.0.113.7");
  });

  it("groups an IPv6 address to its /64", () => {
    expect(keyFor("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe("2001:db8:1:2::/64");
  });

  it("writes the /64 prefix the same way however the address is spelled", () => {
    const expected = "2001:db8:0:0::/64";
    expect(keyFor("2001:0db8:0000:0000:1:2:3:4")).toBe(expected);
    expect(keyFor("2001:DB8::1")).toBe(expected);
  });

  it("gives one key for 1,000 addresses inside one /64", () => {
    const keys = new Set<string | null>();
    for (let i = 0; i < 1000; i++) {
      const tail = [i, i * 7 + 1, (i * 31) % 65536, 0xffff - i].map((n) => n.toString(16)).join(":");
      keys.add(keyFor(`2001:db8:a:b:${tail}`));
    }
    expect(keys).toEqual(new Set(["2001:db8:a:b::/64"]));
  });

  it("gives different keys to different /64 networks", () => {
    expect(keyFor("2001:db8:a:b::1")).not.toBe(keyFor("2001:db8:a:c::1"));
  });

  it("ignores a forged X-Forwarded-For or X-Real-IP header", () => {
    const plain = keyFor("203.0.113.7");
    const forged = keyFor("203.0.113.7", {
      "x-forwarded-for": "198.51.100.1",
      "x-real-ip": "198.51.100.2",
    });
    expect(forged).toBe(plain);
  });

  it("gives null when the platform has no address, even if headers carry one", () => {
    expect(keyFor(undefined, { "x-forwarded-for": "198.51.100.1", "x-real-ip": "198.51.100.2" })).toBeNull();
  });

  it("gives null for an empty or unparseable address", () => {
    for (const bad of ["", "not-an-ip", "999.1.1.1", "2001:db8::zz", "203.0.113.7, 198.51.100.1"]) {
      expect(keyFor(bad), bad).toBeNull();
    }
  });
});
