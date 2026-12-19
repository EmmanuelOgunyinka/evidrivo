"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createCheckpoint, createCourse, requireInstructor } from "@/server/checkpoints";
import { toUserFacingMessage } from "@/server/user-facing-error";
import { parseCalendarDate } from "@/server/dates";

export async function createCourseAction(
  _prevState: unknown,
  formData: FormData,
): Promise<{ error: string } | { ok: true }> {
  const instructor = await requireInstructor();
  const name = String(formData.get("name") ?? "").trim();
  const term = String(formData.get("term") ?? "").trim();
  const endsOnRaw = String(formData.get("endsOn") ?? "");

  try {
    await createCourse({
      instructorId: instructor.id,
      name,
      term,
      // M3: parsed as a UTC calendar date so it round-trips to the exact
      // day the instructor picked regardless of the server's timezone.
      endsOn: endsOnRaw ? parseCalendarDate(endsOnRaw) : null,
    });
  } catch (error) {
    return { error: toUserFacingMessage(error) };
  }

  revalidatePath("/courses");
  return { ok: true };
}

/**
 * On success this redirects (to the new checkpoint's author page) rather
 * than returning -- redirect() throws internally, so the {error} branch
 * is the only value this ever actually resolves with.
 */
export async function createCheckpointAction(
  courseId: string,
  _prevState: unknown,
  formData: FormData,
): Promise<{ error: string }> {
  const instructor = await requireInstructor();
  const title = String(formData.get("title") ?? "").trim();
  const assignmentText = String(formData.get("assignmentText") ?? "").trim();
  const rubricRaw = String(formData.get("rubricText") ?? "").trim();
  const objectivesRaw = String(formData.get("objectives") ?? "");
  const objectiveList = objectivesRaw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  let checkpointId: string;
  try {
    checkpointId = await createCheckpoint({
      instructorId: instructor.id,
      courseId,
      title,
      assignmentText,
      rubricText: rubricRaw.length > 0 ? rubricRaw : null,
      objectives: objectiveList,
    });
  } catch (error) {
    return { error: toUserFacingMessage(error) };
  }

  redirect(`/checkpoints/${checkpointId}/author`);
}
