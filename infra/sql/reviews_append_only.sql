-- FR-27/NFR-08: a submitted review is immutable. plpgsql is built-in (no CREATE EXTENSION)
-- and the reviews table is created earlier in this same migration, so appending is order-safe.
CREATE OR REPLACE FUNCTION prevent_review_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'reviews are append-only (FR-27)';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS reviews_append_only ON reviews;
CREATE TRIGGER reviews_append_only
  BEFORE UPDATE OR DELETE ON reviews
  FOR EACH ROW EXECUTE FUNCTION prevent_review_mutation();