BEGIN;

CREATE TABLE "chat_streams" (
    "match_id" UUID NOT NULL,
    "last_seq" BIGINT NOT NULL DEFAULT 0,
    CONSTRAINT "chat_streams_pkey" PRIMARY KEY ("match_id"),
    CONSTRAINT "chat_streams_cursor" CHECK ("last_seq" BETWEEN 0 AND 9007199254740991),
    CONSTRAINT "chat_streams_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "chat_messages" (
    "match_id" UUID NOT NULL,
    "seq" BIGINT NOT NULL,
    "author_id" UUID NOT NULL,
    "author_name" VARCHAR(100) NOT NULL,
    "text" TEXT NOT NULL,
    "idempotency_key" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("match_id", "seq"),
    CONSTRAINT "chat_messages_cursor" CHECK ("seq" BETWEEN 1 AND 9007199254740991),
    CONSTRAINT "chat_messages_text_length" CHECK (char_length("text") BETWEEN 1 AND 280),
    CONSTRAINT "chat_messages_match_id_fkey" FOREIGN KEY ("match_id") REFERENCES "chat_streams"("match_id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "chat_messages_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE UNIQUE INDEX "chat_messages_match_id_author_id_idempotency_key_key" ON "chat_messages" ("match_id", "author_id", "idempotency_key");
CREATE INDEX "chat_messages_author_id_idx" ON "chat_messages" ("author_id");
INSERT INTO "chat_streams" ("match_id") SELECT "id" FROM "matches";

COMMIT;
