export interface CopyResult {
  ok: boolean;
  error?: string;
}

/**
 * Attempts real clipboard write using navigator.clipboard.writeText.
 * Never reports success unless the write actually resolves.
 */
export async function copyToClipboard(text: string): Promise<CopyResult> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    return {
      ok: false,
      error: 'Clipboard API is unavailable in this browser context. Please copy the text manually.',
    };
  }
  try {
    await navigator.clipboard.writeText(text);
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Clipboard permission was denied. Please select and copy the text manually below.',
    };
  }
}

export async function readFromClipboard(): Promise<{ ok: boolean; text?: string; error?: string }> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
    return {
      ok: false,
      error: 'Clipboard read is unavailable here. Press Ctrl+V / Cmd+V inside the text box instead.',
    };
  }
  try {
    const text = await navigator.clipboard.readText();
    return { ok: true, text };
  } catch {
    return {
      ok: false,
      error: 'Clipboard permission was denied. Press Ctrl+V / Cmd+V inside the text box to paste.',
    };
  }
}
