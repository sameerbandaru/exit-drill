import { sha256 } from "./fixture";

/** Extract the reader's embedded data payload (without UI status labels). */
export function embeddedReaderData(html: string): unknown | null {
  const match = html.match(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1]!);
    if (!parsed || typeof parsed !== "object") return null;
    delete (parsed as Record<string, unknown>).statusLabels;
    return parsed;
  } catch {
    return null;
  }
}

/** The reader digest is SHA-256 over the embedded data JSON. */
export async function artifactDigestFromHtml(html: string): Promise<string | null> {
  const data = embeddedReaderData(html);
  if (!data) return null;
  return sha256(new TextEncoder().encode(JSON.stringify(data)));
}
