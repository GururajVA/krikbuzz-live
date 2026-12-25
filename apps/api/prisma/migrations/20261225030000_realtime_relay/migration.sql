BEGIN;

ALTER TABLE "match_event_outbox"
  ADD COLUMN "lease_until" TIMESTAMPTZ(6),
  ADD COLUMN "lease_token" UUID,
  ADD CONSTRAINT "match_event_outbox_lease_pair" CHECK (
    ("lease_until" IS NULL) = ("lease_token" IS NULL)
    AND ("published_at" IS NULL OR "lease_token" IS NULL)
  );

CREATE INDEX "match_event_outbox_lease_token_idx" ON "match_event_outbox" ("lease_token");

COMMIT;
