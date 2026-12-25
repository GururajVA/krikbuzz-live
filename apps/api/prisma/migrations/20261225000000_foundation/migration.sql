BEGIN;

CREATE TYPE "team_side" AS ENUM ('HOME', 'AWAY');

CREATE TABLE "matches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "public_id" TEXT NOT NULL,
    "current_event_seq" BIGINT NOT NULL DEFAULT 0,
    "last_cycle_ordinal" BIGINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "matches_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "matches_public_id_not_blank" CHECK (btrim("public_id") <> ''),
    CONSTRAINT "matches_counters_nonnegative" CHECK ("current_event_seq" >= 0 AND "last_cycle_ordinal" >= 0)
);

CREATE TABLE "match_cycles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "match_id" UUID NOT NULL,
    "ordinal" BIGINT NOT NULL,
    "rules_version" TEXT NOT NULL,
    "generator_version" TEXT NOT NULL,
    "seed" BIGINT NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(6),

    CONSTRAINT "match_cycles_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "match_cycles_ordinal_positive" CHECK ("ordinal" > 0),
    CONSTRAINT "match_cycles_rule_versions_not_blank" CHECK (
        btrim("rules_version") <> '' AND btrim("generator_version") <> ''
    ),
    CONSTRAINT "match_cycles_end_after_start" CHECK ("ended_at" >= "started_at"),
    CONSTRAINT "match_cycles_match_id_fkey" FOREIGN KEY ("match_id")
        REFERENCES "matches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "teams" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "display_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "teams_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "teams_display_name_not_blank" CHECK (btrim("display_name") <> '')
);

CREATE TABLE "players" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "display_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "players_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "players_display_name_not_blank" CHECK (btrim("display_name") <> '')
);

CREATE TABLE "cycle_teams" (
    "cycle_id" UUID NOT NULL,
    "side" "team_side" NOT NULL,
    "team_id" UUID NOT NULL,
    "display_name" TEXT NOT NULL,

    CONSTRAINT "cycle_teams_pkey" PRIMARY KEY ("cycle_id", "side"),
    CONSTRAINT "cycle_teams_display_name_not_blank" CHECK (btrim("display_name") <> ''),
    CONSTRAINT "cycle_teams_cycle_id_fkey" FOREIGN KEY ("cycle_id")
        REFERENCES "match_cycles"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "cycle_teams_team_id_fkey" FOREIGN KEY ("team_id")
        REFERENCES "teams"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "cycle_players" (
    "cycle_id" UUID NOT NULL,
    "player_id" UUID NOT NULL,
    "side" "team_side" NOT NULL,
    "display_name" TEXT NOT NULL,
    "batting_order" SMALLINT NOT NULL,
    "bowling_order" SMALLINT,

    CONSTRAINT "cycle_players_pkey" PRIMARY KEY ("cycle_id", "player_id"),
    CONSTRAINT "cycle_players_display_name_not_blank" CHECK (btrim("display_name") <> ''),
    CONSTRAINT "cycle_players_order_positive" CHECK (
        "batting_order" > 0 AND ("bowling_order" IS NULL OR "bowling_order" > 0)
    ),
    CONSTRAINT "cycle_players_cycle_id_side_fkey" FOREIGN KEY ("cycle_id", "side")
        REFERENCES "cycle_teams"("cycle_id", "side") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "cycle_players_player_id_fkey" FOREIGN KEY ("player_id")
        REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE UNIQUE INDEX "matches_public_id_key" ON "matches"("public_id");
CREATE UNIQUE INDEX "match_cycles_match_id_ordinal_key" ON "match_cycles"("match_id", "ordinal");
CREATE UNIQUE INDEX "match_cycles_match_id_id_key" ON "match_cycles"("match_id", "id");
CREATE UNIQUE INDEX "match_cycles_one_active_per_match" ON "match_cycles"("match_id") WHERE "ended_at" IS NULL;
CREATE UNIQUE INDEX "cycle_teams_cycle_id_team_id_key" ON "cycle_teams"("cycle_id", "team_id");
CREATE INDEX "cycle_teams_team_id_idx" ON "cycle_teams"("team_id");
CREATE UNIQUE INDEX "cycle_players_cycle_id_side_batting_order_key" ON "cycle_players"("cycle_id", "side", "batting_order");
CREATE UNIQUE INDEX "cycle_players_cycle_id_side_bowling_order_key" ON "cycle_players"("cycle_id", "side", "bowling_order");
CREATE INDEX "cycle_players_player_id_idx" ON "cycle_players"("player_id");

COMMIT;
