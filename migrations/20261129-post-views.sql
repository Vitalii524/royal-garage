BEGIN;
CREATE TABLE IF NOT EXISTS forum_topic_views (
 topic_id UUID NOT NULL REFERENCES forum_topics(id) ON DELETE CASCADE,
 viewer_key CHAR(64) NOT NULL,
 viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 PRIMARY KEY(topic_id,viewer_key)
);
COMMIT;
