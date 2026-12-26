CREATE TABLE "ai_usage_hours" (
    "hour" TIMESTAMPTZ(6) NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "task" TEXT NOT NULL,
    "requests" BIGINT NOT NULL DEFAULT 0,
    "failed_requests" BIGINT NOT NULL DEFAULT 0,
    "rate_limited_requests" BIGINT NOT NULL DEFAULT 0,
    "unmetered_requests" BIGINT NOT NULL DEFAULT 0,
    "unpriced_requests" BIGINT NOT NULL DEFAULT 0,
    "input_tokens" BIGINT NOT NULL DEFAULT 0,
    "output_tokens" BIGINT NOT NULL DEFAULT 0,
    "estimated_nano_usd" BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY ("hour", "provider", "model", "task")
);
