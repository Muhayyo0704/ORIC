import { describe, expect, it } from "vitest";

import { isValidRepoName, isValidUsername, normalizeFilePath } from "@/lib/validation";

describe("repository names", () => {
  it("accepts letters, digits, dot, dash and underscore", () => {
    expect(isValidRepoName("uz-connect_app.v2")).toBe(true);
  });
  it("rejects spaces, slashes, empty and dot-only names", () => {
    expect(isValidRepoName("my repo")).toBe(false);
    expect(isValidRepoName("a/b")).toBe(false);
    expect(isValidRepoName("")).toBe(false);
    expect(isValidRepoName("..")).toBe(false);
  });
});

describe("usernames", () => {
  it("allows lowercase letters, digits and dashes only", () => {
    expect(isValidUsername("ali-2026")).toBe(true);
    expect(isValidUsername("Ali")).toBe(false);
    expect(isValidUsername("-ali")).toBe(false);
  });
});

describe("file paths", () => {
  it("trims and removes extra slashes", () => {
    expect(normalizeFilePath(" /src//app.ts ")).toBe("src/app.ts");
  });
  it("rejects empty paths and parent-folder jumps", () => {
    expect(normalizeFilePath(" / ")).toBeNull();
    expect(normalizeFilePath("../secret")).toBeNull();
  });
});
