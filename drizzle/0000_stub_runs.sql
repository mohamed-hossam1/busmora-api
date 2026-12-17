CREATE SCHEMA "stub";
--> statement-breakpoint
CREATE TYPE "stub"."run_status" AS ENUM('pending', 'running', 'completed', 'failed');--> statement-breakpoint
CREATE TABLE "stub"."stub_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"status" "stub"."run_status" DEFAULT 'pending' NOT NULL,
	"result_summary" text,
	"error_code" text,
	"error_message" text,
	"error_kind" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stub_runs_error_kind" CHECK ("stub"."stub_runs"."error_kind" IS NULL OR "stub"."stub_runs"."error_kind" IN ('retryable','terminal','unknown'))
);
--> statement-breakpoint
CREATE INDEX "stub_runs_workspace_idx" ON "stub"."stub_runs" USING btree ("workspace_id");