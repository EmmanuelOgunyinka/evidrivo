import { NextResponse } from "next/server";
import { requireInstructor } from "@/server/checkpoints";
import { instructorCsv } from "@/server/export";

/**
 * The instructor's own roster export: every participant by pseudonym,
 * never gated on research consent (an instructor already has access to
 * their own students' raw responses -- that consent question governs
 * research use only, per `src/content/consent-v1.ts`).
 *
 * Cross-instructor and not-found both surface as a plain 404, matching
 * the "not found, never forbidden" shape used everywhere else in the
 * instructor-facing surface (I5) -- this route does not attempt to
 * distinguish the two for the same reason `assertOwnsCheckpoint` does not.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const instructor = await requireInstructor();
  const { id } = await params;

  try {
    const csv = await instructorCsv(instructor.id, id);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="checkpoint-${id}-instructor.csv"`,
      },
    });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
