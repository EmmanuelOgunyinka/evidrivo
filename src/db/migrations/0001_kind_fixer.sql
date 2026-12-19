ALTER TABLE "clusters" DROP CONSTRAINT "clusters_confirmed_by_instructors_id_fk";
--> statement-breakpoint
ALTER TABLE "review_events" DROP CONSTRAINT "review_events_instructor_id_instructors_id_fk";
--> statement-breakpoint
ALTER TABLE "review_events" ALTER COLUMN "instructor_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "clusters" ADD CONSTRAINT "clusters_confirmed_by_instructors_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."instructors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_events" ADD CONSTRAINT "review_events_instructor_id_instructors_id_fk" FOREIGN KEY ("instructor_id") REFERENCES "public"."instructors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participants" ADD CONSTRAINT "participants_label_shape" CHECK ("participants"."label" ~ '^P-[0-9]{3,}$');