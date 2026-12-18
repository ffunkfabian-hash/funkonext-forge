import { PREVIEW_ASSEMBLY_MAX_TRIANGLES, type GeometryPart, type StructuredIssue } from "@funkonext/contracts";

const IDLE_MS = 700;

/**
 * The quick preview leaves out the check for floating and overlapping parts on large models. Once nothing has been
 * changed for a moment, this fetches its notes with a full check. Null if there is nothing to add.
 */
export async function issuesAfterPause(
  parts: ReadonlyArray<Pick<GeometryPart, "mesh">>,
  signal: AbortSignal,
  check: () => Promise<{ issues?: StructuredIssue[] }>
): Promise<StructuredIssue[] | null> {
  if (parts.reduce((n, p) => n + (p.mesh?.triangleCount ?? 0), 0) <= PREVIEW_ASSEMBLY_MAX_TRIANGLES) return null;
  await new Promise((resolve) => setTimeout(resolve, IDLE_MS));
  if (signal.aborted) return null;
  try {
    const { issues } = await check();
    return signal.aborted ? null : (issues ?? null);
  } catch {
    // The model itself is already on screen, and the download is checked again anyway
    return null;
  }
}
