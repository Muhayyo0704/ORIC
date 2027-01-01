import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RepoUpload } from "@/components/RepoUpload";

const mocks = vi.hoisted(() => ({
  insert: vi.fn(), remove: vi.fn(), upload: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ insert: mocks.insert }),
    storage: { from: () => ({ remove: mocks.remove }) },
  },
}));
vi.mock("@/lib/uploads", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/uploads")>();
  return { ...original, uploadRepoFile: mocks.upload };
});

function selectFile(size: number) {
  // Only the declared size is simulated; these tests never transmit file bytes.
  const file = new File(["test"], "project.zip", { type: "application/zip" });
  Object.defineProperty(file, "size", { value: size });
  fireEvent.change(screen.getByLabelText("Faylni tanlang"), { target: { files: [file] } });
}

describe("repository file upload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.insert.mockResolvedValue({ error: null });
    mocks.remove.mockResolvedValue({ error: null });
    mocks.upload.mockResolvedValue(undefined);
  });

  it("saves metadata for a 600 MB file after upload succeeds", async () => {
    const onUploaded = vi.fn().mockResolvedValue(undefined);
    render(<RepoUpload repoId="repo-id" existingPaths={[]} onUploaded={onUploaded} />);
    fireEvent.click(screen.getByRole("button", { name: "Fayl yuklash" }));
    selectFile(600 * 1024 * 1024);
    fireEvent.click(screen.getByRole("button", { name: "Yuklash" }));
    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith("project.zip"));
    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({
      repo_id: "repo-id", size_bytes: 600 * 1024 * 1024,
      storage_path: expect.stringMatching(/^repo-id\/[^/]+\/file$/), content: "",
    }));
  });

  it("never uploads a file one byte over 600 MB", async () => {
    render(<RepoUpload repoId="repo-id" existingPaths={[]} onUploaded={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Fayl yuklash" }));
    selectFile(600 * 1024 * 1024 + 1);
    expect(screen.getByRole("alert")).toHaveTextContent("600 MB dan oshmasligi kerak");
    expect(screen.getByRole("button", { name: "Yuklash" })).toBeDisabled();
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("cancels a running upload without saving file metadata", async () => {
    mocks.upload.mockImplementation((_file, _path, _progress, signal: AbortSignal) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new Error("Yuklash bekor qilindi.")), { once: true });
    }));
    render(<RepoUpload repoId="repo-id" existingPaths={[]} onUploaded={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Fayl yuklash" }));
    selectFile(12);
    fireEvent.click(screen.getByRole("button", { name: "Yuklash" }));
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Bekor qilish" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Yuklash bekor qilindi."));
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.remove).toHaveBeenCalledTimes(1);
  });
});