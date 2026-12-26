BEGIN;

CREATE TABLE push_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    device_id UUID NOT NULL,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    expires_at TIMESTAMPTZ(6),
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT push_subscriptions_user_id_device_id_key UNIQUE (user_id, device_id)
);
CREATE INDEX push_subscriptions_match_fanout_idx ON push_subscriptions(match_id, id) WHERE enabled;
CREATE INDEX push_subscriptions_expiry_idx ON push_subscriptions(expires_at) WHERE expires_at IS NOT NULL;

CREATE TABLE push_wickets (
    match_id UUID NOT NULL,
    seq BIGINT NOT NULL,
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    cursor UUID,
    expanded_at TIMESTAMPTZ(6),
    PRIMARY KEY (match_id, seq),
    FOREIGN KEY (match_id, seq) REFERENCES deliveries(match_id, seq) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX push_wickets_created_idx ON push_wickets(created_at);
CREATE INDEX push_wickets_pending_idx ON push_wickets(created_at) WHERE expanded_at IS NULL;

CREATE TABLE push_attempts (
    match_id UUID NOT NULL,
    seq BIGINT NOT NULL,
    subscription_id UUID NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE ON UPDATE RESTRICT,
    try_count INTEGER NOT NULL DEFAULT 0 CHECK (try_count >= 0),
    available_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    lease_token UUID,
    lease_until TIMESTAMPTZ(6),
    outcome TEXT CHECK (outcome IN ('accepted', 'skipped', 'failed')),
    CHECK ((lease_token IS NULL) = (lease_until IS NULL)),
    PRIMARY KEY (match_id, seq, subscription_id),
    FOREIGN KEY (match_id, seq) REFERENCES push_wickets(match_id, seq) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX push_attempts_subscription_id_idx ON push_attempts(subscription_id);
CREATE INDEX push_attempts_due_idx ON push_attempts(available_at, match_id, seq, subscription_id) WHERE outcome IS NULL;

CREATE FUNCTION enqueue_wicket_push() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO push_wickets(match_id, seq) VALUES (NEW.match_id, NEW.seq);
    RETURN NEW;
END;
$$;
CREATE TRIGGER delivery_wicket_push
    AFTER INSERT ON deliveries FOR EACH ROW
    WHEN (NEW.dismissal_kind IS NOT NULL)
    EXECUTE FUNCTION enqueue_wicket_push();

COMMIT;
