BEGIN;

-- AlterTable
ALTER TABLE "matches" ADD COLUMN     "next_delivery_at" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "match_cycles" ADD COLUMN     "first_batting_side" "team_side" NOT NULL DEFAULT 'HOME',
ADD COLUMN     "result" JSONB;

-- CreateTable
CREATE TABLE "innings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "cycle_id" UUID NOT NULL,
    "number" SMALLINT NOT NULL,
    "batting_side" "team_side" NOT NULL,
    "state" JSONB NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL,
    "ended_at" TIMESTAMPTZ(6),

    CONSTRAINT "innings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "over_states" (
    "innings_id" UUID NOT NULL,
    "number" SMALLINT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "legal_balls" SMALLINT NOT NULL DEFAULT 0,
    "runs" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMPTZ(6) NOT NULL,
    "ended_at" TIMESTAMPTZ(6),

    CONSTRAINT "over_states_pkey" PRIMARY KEY ("innings_id","number")
);

-- CreateTable
CREATE TABLE "deliveries" (
    "match_id" UUID NOT NULL,
    "seq" BIGINT NOT NULL,
    "cycle_id" UUID NOT NULL,
    "innings_id" UUID NOT NULL,
    "over_number" SMALLINT NOT NULL,
    "attempt" INTEGER NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "running_runs" SMALLINT NOT NULL,
    "run_source" VARCHAR(7) NOT NULL,
    "boundary" SMALLINT NOT NULL,
    "striker_id" UUID NOT NULL,
    "non_striker_id" UUID NOT NULL,
    "bowler_id" UUID NOT NULL,
    "dismissal_kind" VARCHAR(7),
    "dismissed_id" UUID,
    "fielder_id" UUID,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "event" JSONB NOT NULL,

    CONSTRAINT "deliveries_pkey" PRIMARY KEY ("match_id","seq")
);

-- CreateTable
CREATE TABLE "match_event_outbox" (
    "match_id" UUID NOT NULL,
    "seq" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMPTZ(6),

    CONSTRAINT "match_event_outbox_pkey" PRIMARY KEY ("match_id","seq")
);

-- CreateIndex
CREATE UNIQUE INDEX "innings_cycle_id_number_key" ON "innings"("cycle_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "innings_cycle_id_id_key" ON "innings"("cycle_id", "id");

-- CreateIndex
CREATE INDEX "deliveries_cycle_id_seq_idx" ON "deliveries"("cycle_id", "seq");

-- CreateIndex
CREATE INDEX "deliveries_innings_id_over_number_idx" ON "deliveries"("innings_id", "over_number");

-- CreateIndex
CREATE UNIQUE INDEX "deliveries_innings_id_attempt_key" ON "deliveries"("innings_id", "attempt");

-- AddForeignKey
ALTER TABLE "innings" ADD CONSTRAINT "innings_cycle_id_fkey" FOREIGN KEY ("cycle_id") REFERENCES "match_cycles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "over_states" ADD CONSTRAINT "over_states_innings_id_fkey" FOREIGN KEY ("innings_id") REFERENCES "innings"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_innings_id_over_number_fkey" FOREIGN KEY ("innings_id", "over_number") REFERENCES "over_states"("innings_id", "number") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_cycle_id_innings_id_fkey" FOREIGN KEY ("cycle_id", "innings_id") REFERENCES "innings"("cycle_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_match_id_cycle_id_fkey" FOREIGN KEY ("match_id", "cycle_id") REFERENCES "match_cycles"("match_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_cycle_id_striker_id_fkey" FOREIGN KEY ("cycle_id", "striker_id") REFERENCES "cycle_players"("cycle_id", "player_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_cycle_id_non_striker_id_fkey" FOREIGN KEY ("cycle_id", "non_striker_id") REFERENCES "cycle_players"("cycle_id", "player_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_cycle_id_bowler_id_fkey" FOREIGN KEY ("cycle_id", "bowler_id") REFERENCES "cycle_players"("cycle_id", "player_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_cycle_id_dismissed_id_fkey" FOREIGN KEY ("cycle_id", "dismissed_id") REFERENCES "cycle_players"("cycle_id", "player_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_cycle_id_fielder_id_fkey" FOREIGN KEY ("cycle_id", "fielder_id") REFERENCES "cycle_players"("cycle_id", "player_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "match_event_outbox" ADD CONSTRAINT "match_event_outbox_match_id_seq_fkey" FOREIGN KEY ("match_id", "seq") REFERENCES "deliveries"("match_id", "seq") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "matches" ADD CONSTRAINT "matches_safe_sequence" CHECK ("current_event_seq" <= 9007199254740991);
ALTER TABLE "match_cycles" ADD CONSTRAINT "match_cycles_result_boundary"
  CHECK (("result" IS NULL) = ("ended_at" IS NULL));
ALTER TABLE "innings" ADD CONSTRAINT "innings_valid_number" CHECK ("number" IN (1, 2));
ALTER TABLE "innings" ADD CONSTRAINT "innings_valid_interval" CHECK ("ended_at" >= "started_at");
ALTER TABLE "over_states" ADD CONSTRAINT "over_states_valid_totals"
  CHECK ("number" BETWEEN 1 AND 20 AND "legal_balls" BETWEEN 0 AND 6 AND "attempts" >= "legal_balls" AND "runs" >= 0);
ALTER TABLE "over_states" ADD CONSTRAINT "over_states_valid_interval" CHECK ("ended_at" >= "started_at");
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_valid_scoring" CHECK (
  "seq" BETWEEN 1 AND 9007199254740991 AND "attempt" > 0
  AND "kind" IN ('legal', 'wide', 'no_ball') AND "run_source" IN ('bat', 'bye', 'leg_bye')
  AND ("kind" <> 'wide' OR "run_source" = 'bat')
  AND "running_runs" BETWEEN 0 AND 3 AND "boundary" IN (0, 4, 6)
  AND ("boundary" = 0 OR ("kind" <> 'wide' AND "run_source" = 'bat' AND "running_runs" = 0 AND "dismissed_id" IS NULL))
  AND "striker_id" <> "non_striker_id"
);
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_valid_dismissal" CHECK (
  ("dismissal_kind" IS NULL AND "dismissed_id" IS NULL AND "fielder_id" IS NULL)
  OR ("dismissal_kind" IS NOT NULL AND "dismissed_id" IS NOT NULL AND (
    ("dismissal_kind" = 'run_out' AND "fielder_id" IS NOT NULL AND "dismissed_id" IN ("striker_id", "non_striker_id"))
    OR ("dismissal_kind" IN ('bowled', 'lbw', 'caught') AND "kind" = 'legal'
      AND "running_runs" = 0 AND "dismissed_id" = "striker_id"
      AND (("dismissal_kind" = 'caught') = ("fielder_id" IS NOT NULL)))
  ))
);
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_event_identity" CHECK (coalesce(
  ("event"->>'seq')::BIGINT = "seq" AND ("event"->>'cycleId')::UUID = "cycle_id"
  AND ("event"->>'inningsId')::UUID = "innings_id", false));
CREATE INDEX "match_event_outbox_pending" ON "match_event_outbox" ("created_at", "match_id", "seq") WHERE "published_at" IS NULL;

COMMIT;
