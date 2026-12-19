import {
  pgTable, uuid, text, timestamp, integer, boolean,
  doublePrecision, jsonb, pgEnum, uniqueIndex, index, check,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";

export const checkpointStatus = pgEnum("checkpoint_status", [
  "draft", "published", "closed",
]);
export const questionKind = pgEnum("question_kind", [
  "explain_reasoning", "diagnose_error", "apply_changed_scenario",
]);
export const questionProvenance = pgEnum("question_provenance", [
  "accepted_as_drafted", "edited", "authored",
]);
export const evidenceStatus = pgEnum("evidence_status", [
  "sufficient", "mixed", "insufficient", "review_required",
]);
export const statusSource = pgEnum("status_source", ["derived", "instructor"]);
export const clusterState = pgEnum("cluster_state", [
  "unreviewed", "confirmed", "rejected",
]);
export const runState = pgEnum("run_state", ["pending", "succeeded", "failed"]);
export const jobState = pgEnum("job_state", [
  "queued", "running", "succeeded", "failed",
]);

export const instructors = pgTable("instructors", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const magicLinks = pgTable("magic_links", {
  id: uuid("id").primaryKey().defaultRandom(),
  instructorId: uuid("instructor_id").notNull().references(() => instructors.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  instructorId: uuid("instructor_id").notNull().references(() => instructors.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// I4 fix round 2: a single counter row per throttle key, upserted in one
// atomic statement (see checkAndRecordThrottleHit in src/server/auth.ts).
// The original shape here was a hit log (one row per attempt) checked
// with a separate SELECT before the INSERT that recorded it -- two
// statements, so concurrent callers could each read "under the limit"
// before either of them wrote, sailing straight past it. A counter row
// upserted with INSERT ... ON CONFLICT DO UPDATE ... RETURNING has no
// separate read step: Postgres's own row lock for the upsert is what
// serialises concurrent callers, and the RETURNING count is the
// authoritative post-increment value.
//
// I5: this table backs every rolling-window throttle in the app, not
// just sign-in -- `checkAndRecordThrottleHit` (src/server/auth.ts) is a
// generic primitive, reused by `draftQuestionsFor`
// (src/server/checkpoints.ts) to throttle model-triggering question
// drafting, per spec sec. 11's "and model-triggering operations". `key`
// is always feature-prefixed -- "email:<normalised address>",
// "ip:<client ip>", or "draft_questions:<instructor id>" today -- so
// distinct throttles can never collide or exhaust each other's budget,
// and a future throttle only needs its own prefix, never a new table.
export const authThrottleCounters = pgTable("auth_throttle_counters", {
  key: text("key").primaryKey(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull().defaultNow(),
  count: integer("count").notNull().default(1),
});

export const courses = pgTable("courses", {
  id: uuid("id").primaryKey().defaultRandom(),
  instructorId: uuid("instructor_id").notNull().references(() => instructors.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  term: text("term").notNull(),
  endsOn: timestamp("ends_on", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const checkpoints = pgTable("checkpoints", {
  id: uuid("id").primaryKey().defaultRandom(),
  courseId: uuid("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  assignmentText: text("assignment_text").notNull(),
  rubricText: text("rubric_text"),
  status: checkpointStatus("status").notNull().default("draft"),
  accessToken: text("access_token").notNull().unique(),
  consentVersion: text("consent_version").notNull().default("v1"),
  opensAt: timestamp("opens_at", { withTimezone: true }),
  closesAt: timestamp("closes_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const objectives = pgTable("objectives", {
  id: uuid("id").primaryKey().defaultRandom(),
  checkpointId: uuid("checkpoint_id").notNull().references(() => checkpoints.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  text: text("text").notNull(),
});

export const questions = pgTable("questions", {
  id: uuid("id").primaryKey().defaultRandom(),
  checkpointId: uuid("checkpoint_id").notNull().references(() => checkpoints.id, { onDelete: "cascade" }),
  kind: questionKind("kind").notNull(),
  position: integer("position").notNull(),
  draftText: text("draft_text"),
  text: text("text").notNull(),
  objectiveId: uuid("objective_id").references(() => objectives.id, { onDelete: "set null" }),
  provenance: questionProvenance("provenance").notNull(),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
});

export const participants = pgTable("participants", {
  id: uuid("id").primaryKey().defaultRandom(),
  checkpointId: uuid("checkpoint_id").notNull().references(() => checkpoints.id, { onDelete: "cascade" }),
  // Human-readable pseudonym shown to the instructor, e.g. "P-041".
  // Never a name, email, or institutional identifier.
  label: text("label").notNull(),
  linkTokenHash: text("link_token_hash").notNull().unique(),
  linkConsumedAt: timestamp("link_consumed_at", { withTimezone: true }),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  completionCode: text("completion_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  labelPerCheckpoint: uniqueIndex("participants_label_per_checkpoint").on(t.checkpointId, t.label),
  // ProofLoop's core privacy claim is that it stores no student identity.
  // `label` is a generated pseudonym (e.g. "P-041"), never a name, email,
  // or institutional identifier -- enforce the shape at the database
  // layer so a future roster-import feature cannot silently smuggle a
  // real name in past this constraint.
  labelShape: check("participants_label_shape", sql`${t.label} ~ '^P-[0-9]{3,}$'`),
}));

export const consentEvents = pgTable("consent_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  participantId: uuid("participant_id").notNull().references(() => participants.id, { onDelete: "cascade" }),
  consentVersion: text("consent_version").notNull(),
  instructionalConsent: boolean("instructional_consent").notNull(),
  researchConsent: boolean("research_consent").notNull(),
  declined: boolean("declined").notNull().default(false),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
});

export const responses = pgTable("responses", {
  id: uuid("id").primaryKey().defaultRandom(),
  participantId: uuid("participant_id").notNull().references(() => participants.id, { onDelete: "cascade" }),
  questionId: uuid("question_id").notNull().references(() => questions.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  onePerQuestion: uniqueIndex("responses_one_per_question").on(t.participantId, t.questionId),
}));

export const analysisRuns = pgTable("analysis_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  questionId: uuid("question_id").notNull().references(() => questions.id, { onDelete: "cascade" }),
  state: runState("state").notNull().default("pending"),
  modelId: text("model_id").notNull(),
  policyVersion: text("policy_version").notNull(),
  schemaVersion: text("schema_version").notNull(),
  inputHash: text("input_hash").notNull(),
  failureGate: text("failure_gate"),
  failureMessage: text("failure_message"),
  rawOutput: jsonb("raw_output"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

export const clusters = pgTable("clusters", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => analysisRuns.id, { onDelete: "cascade" }),
  modelLabel: text("model_label").notNull(),
  modelDescription: text("model_description").notNull(),
  instructorLabel: text("instructor_label"),
  state: clusterState("state").notNull().default("unreviewed"),
  // Set by the instructor at confirm time. Never written from model output.
  confirmedStatus: evidenceStatus("confirmed_status"),
  // `set null`: a co-taught section or transferred course can mean the
  // confirming instructor isn't the course owner. Deleting that
  // instructor must not be blocked by, or cascade into, someone else's
  // cluster -- the confirmation record survives with attribution cleared.
  confirmedBy: uuid("confirmed_by").references(() => instructors.id, { onDelete: "set null" }),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
});

export const clusterMembers = pgTable("cluster_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  clusterId: uuid("cluster_id").references(() => clusters.id, { onDelete: "cascade" }),
  runId: uuid("run_id").notNull().references(() => analysisRuns.id, { onDelete: "cascade" }),
  responseId: uuid("response_id").notNull().references(() => responses.id, { onDelete: "cascade" }),
  excerpt: text("excerpt"),
  confidence: doublePrecision("confidence").notNull(),
  reassignedByInstructor: boolean("reassigned_by_instructor").notNull().default(false),
}, (t) => ({
  onePerRun: uniqueIndex("cluster_members_one_per_run").on(t.runId, t.responseId),
  byCluster: index("cluster_members_by_cluster").on(t.clusterId),
}));

export const evidenceStatuses = pgTable("evidence_statuses", {
  id: uuid("id").primaryKey().defaultRandom(),
  participantId: uuid("participant_id").notNull().references(() => participants.id, { onDelete: "cascade" }),
  objectiveId: uuid("objective_id").notNull().references(() => objectives.id, { onDelete: "cascade" }),
  runId: uuid("run_id").notNull().references(() => analysisRuns.id, { onDelete: "cascade" }),
  status: evidenceStatus("status").notNull().default("review_required"),
  source: statusSource("source").notNull().default("derived"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  onePerRun: uniqueIndex("evidence_one_per_run").on(t.runId, t.participantId, t.objectiveId),
}));

export const reviewEvents = pgTable("review_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Nullable + `set null`: the recording instructor may not own the
  // course being reviewed (co-taught section, department admin,
  // transferred instructor). Deleting that instructor must not be
  // blocked by, or erase, someone else's review event -- the event and
  // its priorValue/newValue/note survive with attribution cleared.
  // Permanent attribution lives in `audit_events`, which intentionally
  // carries no foreign keys.
  instructorId: uuid("instructor_id").references(() => instructors.id, { onDelete: "set null" }),
  runId: uuid("run_id").references(() => analysisRuns.id, { onDelete: "cascade" }),
  clusterId: uuid("cluster_id").references(() => clusters.id, { onDelete: "cascade" }),
  participantId: uuid("participant_id").references(() => participants.id, { onDelete: "cascade" }),
  action: text("action").notNull(),
  priorValue: jsonb("prior_value"),
  newValue: jsonb("new_value"),
  note: text("note"),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
});

export const jobs = pgTable("jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: text("kind").notNull(),
  payload: jsonb("payload").notNull(),
  state: jobState("state").notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0),
  maxAttempts: integer("max_attempts").notNull().default(5),
  runAfter: timestamp("run_after", { withTimezone: true }).notNull().defaultNow(),
  lastError: text("last_error"),
  // Fencing token: minted fresh on every claim (including a reclaim of a
  // stale `running` row). A worker's terminal write is guarded on this
  // still matching, so a reclaim -- which mints a new token -- silently
  // invalidates whichever worker held the job before it. See F2 in the
  // Task 11/12 fix-round-2 report.
  leaseToken: uuid("lease_token"),
  idempotencyKey: text("idempotency_key").unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const auditEvents = pgTable("audit_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorType: text("actor_type").notNull(),
  actorId: uuid("actor_id"),
  action: text("action").notNull(),
  subjectType: text("subject_type"),
  subjectId: uuid("subject_id"),
  metadata: jsonb("metadata"),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
});

// Drizzle's relational query builder (`db.query.<table>.findFirst({ with })`)
// requires both sides of a relation to be declared with `relations(...)`,
// or it throws `There is not enough information to infer relation` --
// at request time, not at typecheck time, because the relational-query
// types are generated from this config. Every `many(...)` below has a
// matching `one(...)` on the referencing table, and vice versa.

export const coursesRelations = relations(courses, ({ many }) => ({
  checkpoints: many(checkpoints),
}));

export const checkpointsRelations = relations(checkpoints, ({ many, one }) => ({
  course: one(courses, { fields: [checkpoints.courseId], references: [courses.id] }),
  objectives: many(objectives),
  questions: many(questions),
  participants: many(participants),
}));

export const objectivesRelations = relations(objectives, ({ one }) => ({
  checkpoint: one(checkpoints, { fields: [objectives.checkpointId], references: [checkpoints.id] }),
}));

export const questionsRelations = relations(questions, ({ one }) => ({
  checkpoint: one(checkpoints, { fields: [questions.checkpointId], references: [checkpoints.id] }),
}));

export const participantsRelations = relations(participants, ({ one, many }) => ({
  checkpoint: one(checkpoints, { fields: [participants.checkpointId], references: [checkpoints.id] }),
  responses: many(responses),
}));

export const responsesRelations = relations(responses, ({ one, many }) => ({
  participant: one(participants, { fields: [responses.participantId], references: [participants.id] }),
  question: one(questions, { fields: [responses.questionId], references: [questions.id] }),
  clusterMembers: many(clusterMembers),
}));

export const analysisRunsRelations = relations(analysisRuns, ({ one, many }) => ({
  question: one(questions, { fields: [analysisRuns.questionId], references: [questions.id] }),
  clusters: many(clusters),
  clusterMembers: many(clusterMembers),
}));

export const clustersRelations = relations(clusters, ({ one, many }) => ({
  run: one(analysisRuns, { fields: [clusters.runId], references: [analysisRuns.id] }),
  members: many(clusterMembers),
}));

export const clusterMembersRelations = relations(clusterMembers, ({ one }) => ({
  cluster: one(clusters, { fields: [clusterMembers.clusterId], references: [clusters.id] }),
  run: one(analysisRuns, { fields: [clusterMembers.runId], references: [analysisRuns.id] }),
  response: one(responses, { fields: [clusterMembers.responseId], references: [responses.id] }),
}));
