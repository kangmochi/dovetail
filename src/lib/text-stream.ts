export function stripOpenUIFences(text: string): string {
  return text.replace(/^\uFEFF/, "").replace(/```[a-z0-9_-]*/gi, "");
}

interface TextStreamRequestOptions {
  body: unknown;
  signal: AbortSignal;
  onChunk: (accumulatedText: string) => void;
  onResponse?: (response: Response) => void;
}

async function responseError(response: Response): Promise<Error> {
  const payload = await response.json().catch(() => null) as {
    error?: { message?: string };
  } | null;
  return new Error(payload?.error?.message ?? `Request failed (${response.status})`);
}

export async function postForTextStream(
  url: string,
  options: TextStreamRequestOptions,
): Promise<string> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/plain" },
    body: JSON.stringify(options.body),
    signal: options.signal,
  });

  options.onResponse?.(response);
  if (!response.ok) throw await responseError(response);
  if (!response.body) throw new Error("The streaming endpoint returned no response body");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let accumulated = "";
  const append = (chunk: string) => {
    if (!chunk) return;
    accumulated += chunk;
    options.onChunk(accumulated);
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      append(decoder.decode(value, { stream: true }));
    }
    append(decoder.decode());
    return accumulated;
  } finally {
    reader.releaseLock();
  }
}
