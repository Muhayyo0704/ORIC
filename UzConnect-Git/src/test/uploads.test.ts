import { describe, expect, it } from "vitest";
import { uploadSizeError } from "@/lib/uploads";

describe("600 MB file upload limit", () => {
  it("accepts a file of exactly 600 MB", () => {
    expect(uploadSizeError(600 * 1024 * 1024)).toBeNull();
  });
  it("rejects a file even one byte over 600 MB", () => {
    expect(uploadSizeError(600 * 1024 * 1024 + 1)).not.toBeNull();
  });
});