import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { checkpoints } from "@/db/schema";
import { listCourses, requireInstructor } from "@/server/checkpoints";
import { formatCalendarDate } from "@/server/dates";
import { CourseForm } from "./course-form";
import { CheckpointForm } from "./checkpoint-form";
import styles from "./courses.module.css";

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  published: "Published",
  closed: "Closed",
};

export default async function CoursesPage() {
  const instructor = await requireInstructor();
  const courseList = await listCourses(instructor.id);
  const checkpointsByCourse = new Map<string, { id: string; title: string; status: string }[]>();
  for (const course of courseList) {
    const rows = await db
      .select({ id: checkpoints.id, title: checkpoints.title, status: checkpoints.status })
      .from(checkpoints)
      .where(eq(checkpoints.courseId, course.id));
    checkpointsByCourse.set(course.id, rows);
  }

  return (
    <>
      <div className={styles.pageHeading}><div><p className={styles.eyebrow}>FACULTY WORKSPACE</p><h1 className={styles.title}>Your courses</h1><p className={styles.subtitle}>A place for better questions and clearer understanding.</p></div><a href="#add-course" className={styles.addLink}>＋ Add a course</a></div>
      <dl className={styles.stats}><div><dt>Courses</dt><dd>{courseList.length}</dd></div><div><dt>Checkpoints</dt><dd>{Array.from(checkpointsByCourse.values()).reduce((count, rows) => count + rows.length, 0)}</dd></div><div><dt>Published checkpoints</dt><dd>{Array.from(checkpointsByCourse.values()).flat().filter(row => row.status === "published").length}</dd></div></dl>
      <div className={styles.workspaceGrid}>
      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Courses</h2>
        {courseList.length === 0 ? (
          <div className={styles.emptyState}><span className={styles.emptyIcon} aria-hidden="true">＋</span><h3>Your first course starts here</h3><p>Add a course to create your first checkpoint and invite students to share their reasoning.</p><a href="#add-course" className={styles.addLink}>Add your first course →</a></div>
        ) : (
          <ul className={styles.courseList}>
            {courseList.map((course) => {
              const courseCheckpoints = checkpointsByCourse.get(course.id) ?? [];
              return (
                <li key={course.id} className={styles.courseCard}>
                  <div className={styles.courseIcon} aria-hidden="true">▤</div>
                  <h3 className={styles.courseName}>{course.name}</h3>
                  <p className={styles.courseMeta}>
                    {course.term}
                    {course.endsOn
                      ? ` · ends ${formatCalendarDate(course.endsOn)}`
                      : ""}
                  </p>

                  {courseCheckpoints.length === 0 ? (
                    <p className={styles.empty}>No checkpoints yet.</p>
                  ) : (
                    <ul className={styles.checkpointList}>
                      {courseCheckpoints.map((checkpoint) => (
                        <li key={checkpoint.id}>
                          <a
                            href={`/checkpoints/${checkpoint.id}/author`}
                            className={styles.checkpointLink}
                          >
                            {checkpoint.title}
                          </a>{" "}
                  <span className={styles.checkpointStatus} data-status={checkpoint.status}>
                            {STATUS_LABEL[checkpoint.status] ?? checkpoint.status}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                  <details className={styles.newCheckpoint}>
                    <summary className={styles.summary}>Add a checkpoint</summary>
                    <CheckpointForm courseId={course.id} />
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <aside id="add-course" className={styles.createPanel} aria-labelledby="add-course-title"><p className={styles.eyebrow}>MAKE ROOM FOR LEARNING</p><h2 id="add-course-title" className={styles.sectionTitle}>Add a course</h2><p className={styles.panelIntro}>Start with the basics. You can add assignment checkpoints once your course is ready.</p><CourseForm /><div className={styles.tip}><strong>A good checkpoint starts small.</strong><p>Choose one assignment and a few learning objectives. You’ll review each question before publishing.</p></div></aside>
      </div>
    </>
  );
}
