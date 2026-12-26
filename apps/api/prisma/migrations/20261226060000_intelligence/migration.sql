BEGIN;

CREATE TABLE "intelligence_jobs" (
    "match_id" UUID NOT NULL,
    "seq" BIGINT NOT NULL,
    "kind" TEXT NOT NULL CHECK ("kind" IN ('commentary', 'innings_summary')),
    "innings_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "available_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_until" TIMESTAMPTZ(6),
    "lease_token" UUID,
    "attempts" INTEGER NOT NULL DEFAULT 0 CHECK ("attempts" >= 0),
    "completed_at" TIMESTAMPTZ(6),
    "result" JSONB,
    PRIMARY KEY ("match_id", "seq", "kind"),
    FOREIGN KEY ("match_id", "seq") REFERENCES "deliveries" ("match_id", "seq") ON DELETE CASCADE ON UPDATE RESTRICT,
    CHECK (("lease_until" IS NULL) = ("lease_token" IS NULL)),
    CHECK ("completed_at" IS NULL OR ("result" IS NOT NULL AND "lease_token" IS NULL))
);

CREATE INDEX "intelligence_jobs_due_idx"
    ON "intelligence_jobs" ("available_at", "match_id", "seq", "kind") WHERE "completed_at" IS NULL;
CREATE INDEX "intelligence_jobs_fresh_idx"
    ON "intelligence_jobs" ("available_at", "match_id", "seq", "kind") WHERE "completed_at" IS NULL AND "result" IS NULL;
CREATE UNIQUE INDEX "intelligence_jobs_summary_innings_key"
    ON "intelligence_jobs" ("innings_id") WHERE "kind" = 'innings_summary';

CREATE TABLE "intelligence_streams" (
    "match_id" UUID PRIMARY KEY REFERENCES "matches" ("id") ON DELETE CASCADE ON UPDATE RESTRICT,
    "revision" BIGINT NOT NULL DEFAULT 0 CHECK ("revision" BETWEEN 0 AND 9007199254740991)
);

CREATE TABLE "intelligence_updates" (
    "match_id" UUID NOT NULL REFERENCES "intelligence_streams" ("match_id") ON DELETE CASCADE ON UPDATE RESTRICT,
    "revision" BIGINT NOT NULL CHECK ("revision" BETWEEN 1 AND 9007199254740991),
    "event" JSONB NOT NULL,
    PRIMARY KEY ("match_id", "revision")
);

CREATE FUNCTION "enqueue_delivery_intelligence"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO "intelligence_jobs" ("match_id", "seq", "kind", "innings_id")
    VALUES (NEW.match_id, NEW.seq, 'commentary', NEW.innings_id);
    IF NEW.event #>> '{scorecard,endReason}' IS NOT NULL THEN
        INSERT INTO "intelligence_jobs" ("match_id", "seq", "kind", "innings_id")
        VALUES (NEW.match_id, NEW.seq, 'innings_summary', NEW.innings_id);
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "delivery_intelligence_jobs"
    AFTER INSERT ON "deliveries" FOR EACH ROW EXECUTE FUNCTION "enqueue_delivery_intelligence"();

INSERT INTO "intelligence_jobs" ("match_id", "seq", "kind", "innings_id", "created_at")
    SELECT "match_id", "seq", 'commentary', "innings_id", "occurred_at" FROM "deliveries";
INSERT INTO "intelligence_jobs" ("match_id", "seq", "kind", "innings_id", "created_at")
    SELECT "match_id", "seq", 'innings_summary', "innings_id", "occurred_at" FROM "deliveries"
    WHERE "event" #>> '{scorecard,endReason}' IS NOT NULL;

COMMIT;
