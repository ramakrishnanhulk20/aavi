// Covers the exported maxDuration of the check route file. It does not cover how the host applies it.
import { describe, expect, it } from "vitest";

import * as route from "../app/api/check/route";

describe("check route file", () => {
  it("exports maxDuration equal to 60", () => {
    expect((route as { maxDuration?: unknown }).maxDuration).toBe(60);
  });
});
