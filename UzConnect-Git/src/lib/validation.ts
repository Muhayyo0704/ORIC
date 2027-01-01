export function isValidRepoName(name: string): boolean {
  return /^[A-Za-z0-9._-]{1,60}$/.test(name) && name !== "." && name !== "..";
}

export function isValidUsername(username: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,38}$/.test(username);
}

/** Cleans a file path such as " /src//app.ts " to "src/app.ts"; null when it cannot be used. */
export function normalizeFilePath(input: string): string | null {
  const parts = input
    .trim()
    .split("/")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (parts.length === 0) return null;
  if (parts.some((part) => part === "." || part === "..")) return null;
  const path = parts.join("/");
  return path.length <= 200 ? path : null;
}
