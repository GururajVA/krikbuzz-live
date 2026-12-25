BEGIN;

-- CreateEnum
CREATE TYPE "prediction_window_status" AS ENUM ('open', 'locked', 'ready', 'cancel_pending', 'settled', 'void');

-- CreateTable
CREATE TABLE "prediction_windows" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "match_id" UUID NOT NULL,
    "cycle" BIGINT NOT NULL,
    "innings" SMALLINT NOT NULL,
    "over" SMALLINT NOT NULL,
    "status" "prediction_window_status" NOT NULL DEFAULT 'open',
    "runs" INTEGER,
    "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_at" TIMESTAMPTZ(6),
    "finalized_at" TIMESTAMPTZ(6),

    CONSTRAINT "prediction_windows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "predictions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "window_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "bucket" VARCHAR(4) NOT NULL,
    "accepted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "predictions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prediction_settlements" (
    "prediction_id" UUID NOT NULL,
    "points" SMALLINT NOT NULL,
    "settled_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "prediction_settlements_pkey" PRIMARY KEY ("prediction_id")
);

-- CreateTable
CREATE TABLE "prediction_streams" (
    "match_id" UUID NOT NULL,
    "revision" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "prediction_streams_pkey" PRIMARY KEY ("match_id")
);

-- CreateTable
CREATE TABLE "prediction_updates" (
    "match_id" UUID NOT NULL,
    "revision" BIGINT NOT NULL,
    "event" JSONB NOT NULL,

    CONSTRAINT "prediction_updates_pkey" PRIMARY KEY ("match_id","revision")
);

-- CreateIndex
CREATE UNIQUE INDEX "prediction_windows_match_id_cycle_innings_over_key" ON "prediction_windows"("match_id", "cycle", "innings", "over");

-- CreateIndex
CREATE INDEX "predictions_user_id_accepted_at_idx" ON "predictions"("user_id", "accepted_at");

-- CreateIndex
CREATE UNIQUE INDEX "predictions_window_id_user_id_key" ON "predictions"("window_id", "user_id");

-- AddForeignKey
ALTER TABLE "prediction_windows" ADD CONSTRAINT "prediction_windows_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_window_id_fkey" FOREIGN KEY ("window_id") REFERENCES "prediction_windows"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "predictions" ADD CONSTRAINT "predictions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "prediction_settlements" ADD CONSTRAINT "prediction_settlements_prediction_id_fkey" FOREIGN KEY ("prediction_id") REFERENCES "predictions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "prediction_streams" ADD CONSTRAINT "prediction_streams_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "prediction_updates" ADD CONSTRAINT "prediction_updates_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "prediction_streams"("match_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "prediction_windows" ADD CONSTRAINT "prediction_window_coordinates"
  CHECK ("cycle" > 0 AND "innings" BETWEEN 1 AND 2 AND "over" BETWEEN 1 AND 20);
ALTER TABLE "prediction_windows" ADD CONSTRAINT "prediction_window_total"
  CHECK (("runs" IS NULL OR "runs" >= 0) AND ("status" NOT IN ('ready', 'settled') OR "runs" IS NOT NULL));
ALTER TABLE "prediction_windows" ADD CONSTRAINT "prediction_window_finality"
  CHECK (("status" IN ('settled', 'void')) = ("finalized_at" IS NOT NULL));
ALTER TABLE "predictions" ADD CONSTRAINT "prediction_bucket" CHECK ("bucket" IN ('0-5', '6-10', '11+'));
ALTER TABLE "prediction_settlements" ADD CONSTRAINT "prediction_points" CHECK ("points" IN (0, 3, 10));
ALTER TABLE "prediction_streams" ADD CONSTRAINT "prediction_stream_cursor" CHECK ("revision" BETWEEN 0 AND 9007199254740991);
ALTER TABLE "prediction_updates" ADD CONSTRAINT "prediction_update_cursor"
  CHECK (coalesce(("event"->>'revision')::bigint = "revision" AND "revision" > 0, false));
CREATE INDEX "prediction_windows_pending" ON "prediction_windows" ("opened_at", "id")
  WHERE "status" IN ('ready', 'cancel_pending');

-- Continue with the eligible windows of any fixture seeded before this release.
INSERT INTO prediction_streams (match_id) SELECT id FROM matches;

WITH current_fixtures AS (
  SELECT m.id, c.ordinal AS cycle, c.ended_at AS match_ended,
    i.number AS innings, i.ended_at AS innings_ended, coalesce(o.number, 0) + 1 AS next_over
  FROM matches m JOIN match_cycles c ON c.match_id = m.id AND c.ordinal = m.last_cycle_ordinal
  LEFT JOIN LATERAL (
    SELECT id, number, ended_at FROM innings WHERE cycle_id = c.id ORDER BY number DESC LIMIT 1
  ) i ON true
  LEFT JOIN LATERAL (
    SELECT number FROM over_states WHERE innings_id = i.id ORDER BY number DESC LIMIT 1
  ) o ON true
)
INSERT INTO prediction_windows (match_id, cycle, innings, "over")
SELECT id, cycle, coalesce(innings, 1), next_over FROM current_fixtures
  WHERE match_ended IS NULL AND innings_ended IS NULL AND next_over <= 20
UNION
SELECT id, cycle, 2, 1 FROM current_fixtures WHERE match_ended IS NULL AND coalesce(innings, 1) = 1
UNION
SELECT id, cycle + 1, 1, 1 FROM current_fixtures;

COMMIT;
