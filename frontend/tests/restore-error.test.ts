import { describe, expect, it } from "vitest";
import { ApiError } from "../src/lib/http";
import { restoreError } from "../src/lib/restore";

const asleep = (status: number) => new ApiError(status, "x", {}, null, false, undefined, "asleep");

describe("restoreError", () => {
  it.each([429, 503])("a %i from a sleeping server says asleep, not 'may have gone through'", (status) => {
    for (const phase of ["restore", "preview"] as const) {
      expect(restoreError(asleep(status), phase).message).toBe("The server went to sleep. Try again in about a minute.");
    }
  });

  it("a plain 503 on restore keeps the 'safe to try again' text", () => {
    expect(restoreError(new ApiError(503, "x"), "restore").message).toMatch(/safe to try again/);
  });
});
