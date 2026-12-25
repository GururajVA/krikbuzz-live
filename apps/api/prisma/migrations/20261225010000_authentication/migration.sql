BEGIN;

CREATE TYPE "user_role" AS ENUM ('fan', 'admin');

CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" VARCHAR(254) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "user_role" NOT NULL DEFAULT 'fan',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "users_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "users_normalized_email" CHECK ("email" = lower(btrim("email")))
);

CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

COMMIT;
