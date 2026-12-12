export interface ClipboardResult {
  ok: boolean;
}

export async function copyTextToClipboard(text: string): Promise<ClipboardResult> {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard ||
    typeof navigator.clipboard.writeText !== "function"
  ) {
    return { ok: false };
  }

  try {
    await navigator.clipboard.writeText(text);
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
