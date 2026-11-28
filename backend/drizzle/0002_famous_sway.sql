ALTER TABLE "app"."requests" ADD COLUMN "cache_read_tokens" integer;--> statement-breakpoint
ALTER TABLE "app"."requests" ADD COLUMN "cache_write_tokens" integer;--> statement-breakpoint
ALTER TABLE "app"."requests" ADD COLUMN "reasoning_tokens" integer;