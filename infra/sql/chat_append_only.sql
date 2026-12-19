CREATE OR REPLACE FUNCTION prevent_chat_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'chat messages are append-only (clinical record)';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS chat_messages_append_only ON chat_messages;
CREATE TRIGGER chat_messages_append_only
  BEFORE UPDATE OR DELETE ON chat_messages
  FOR EACH ROW EXECUTE FUNCTION prevent_chat_mutation();