CREATE TABLE "app"."evaluation_answers" (
	"answer_id" uuid PRIMARY KEY NOT NULL,
	"comparison_id" uuid NOT NULL,
	"configuration" text NOT NULL,
	"question_id" text NOT NULL,
	"attempt" integer NOT NULL,
	"request_id" uuid,
	"outcome" text NOT NULL,
	"error" text,
	CONSTRAINT "evaluation_answers_request_id_unique" UNIQUE("request_id"),
	CONSTRAINT "evaluation_answers_attempt_unique" UNIQUE("comparison_id","configuration","question_id","attempt"),
	CONSTRAINT "evaluation_answers_outcome_check" CHECK ("app"."evaluation_answers"."outcome" IN ('passed', 'failed', 'error')),
	CONSTRAINT "evaluation_answers_attempt_check" CHECK ("app"."evaluation_answers"."attempt" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."evaluation_check_results" (
	"answer_id" uuid NOT NULL,
	"comparison_id" uuid NOT NULL,
	"check_name" text NOT NULL,
	"pass" boolean NOT NULL,
	"reason" text,
	CONSTRAINT "evaluation_check_results_answer_id_check_name_pk" PRIMARY KEY("answer_id","check_name")
);
--> statement-breakpoint
CREATE TABLE "app"."evaluation_checks" (
	"comparison_id" uuid NOT NULL,
	"check_name" text NOT NULL,
	"label" text NOT NULL,
	"description" text NOT NULL,
	CONSTRAINT "evaluation_checks_comparison_id_check_name_pk" PRIMARY KEY("comparison_id","check_name")
);
--> statement-breakpoint
CREATE TABLE "app"."evaluation_comparisons" (
	"comparison_id" uuid PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"posted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"commit" text NOT NULL,
	"repeat" integer NOT NULL,
	CONSTRAINT "evaluation_comparisons_repeat_check" CHECK ("app"."evaluation_comparisons"."repeat" >= 1)
);
--> statement-breakpoint
CREATE TABLE "app"."evaluation_question_sets" (
	"comparison_id" uuid NOT NULL,
	"prefix" text NOT NULL,
	"city" text NOT NULL,
	"file_sha256" char(64) NOT NULL,
	CONSTRAINT "evaluation_question_sets_comparison_id_prefix_pk" PRIMARY KEY("comparison_id","prefix")
);
--> statement-breakpoint
CREATE TABLE "app"."evaluation_questions" (
	"comparison_id" uuid NOT NULL,
	"question_id" text NOT NULL,
	"set_prefix" text NOT NULL,
	"type" text NOT NULL,
	"question" text NOT NULL,
	CONSTRAINT "evaluation_questions_comparison_id_question_id_pk" PRIMARY KEY("comparison_id","question_id")
);
--> statement-breakpoint
ALTER TABLE "app"."evaluation_answers" ADD CONSTRAINT "evaluation_answers_request_id_requests_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "app"."requests"("request_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."evaluation_answers" ADD CONSTRAINT "evaluation_answers_comparison_id_question_id_evaluation_questions_comparison_id_question_id_fk" FOREIGN KEY ("comparison_id","question_id") REFERENCES "app"."evaluation_questions"("comparison_id","question_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."evaluation_check_results" ADD CONSTRAINT "evaluation_check_results_answer_id_evaluation_answers_answer_id_fk" FOREIGN KEY ("answer_id") REFERENCES "app"."evaluation_answers"("answer_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."evaluation_check_results" ADD CONSTRAINT "evaluation_check_results_comparison_id_check_name_evaluation_checks_comparison_id_check_name_fk" FOREIGN KEY ("comparison_id","check_name") REFERENCES "app"."evaluation_checks"("comparison_id","check_name") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."evaluation_checks" ADD CONSTRAINT "evaluation_checks_comparison_id_evaluation_comparisons_comparison_id_fk" FOREIGN KEY ("comparison_id") REFERENCES "app"."evaluation_comparisons"("comparison_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."evaluation_question_sets" ADD CONSTRAINT "evaluation_question_sets_comparison_id_evaluation_comparisons_comparison_id_fk" FOREIGN KEY ("comparison_id") REFERENCES "app"."evaluation_comparisons"("comparison_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."evaluation_questions" ADD CONSTRAINT "evaluation_questions_comparison_id_set_prefix_evaluation_question_sets_comparison_id_prefix_fk" FOREIGN KEY ("comparison_id","set_prefix") REFERENCES "app"."evaluation_question_sets"("comparison_id","prefix") ON DELETE no action ON UPDATE no action;