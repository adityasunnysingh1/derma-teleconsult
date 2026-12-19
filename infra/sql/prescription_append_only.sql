CREATE OR REPLACE FUNCTION prevent_prescription_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'prescriptions are append-only (BR-03)';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS prescriptions_append_only ON prescriptions;
CREATE TRIGGER prescriptions_append_only
  BEFORE UPDATE OR DELETE ON prescriptions
  FOR EACH ROW EXECUTE FUNCTION prevent_prescription_mutation();

DROP TRIGGER IF EXISTS prescription_medicines_append_only ON prescription_medicines;
CREATE TRIGGER prescription_medicines_append_only
  BEFORE UPDATE OR DELETE ON prescription_medicines
  FOR EACH ROW EXECUTE FUNCTION prevent_prescription_mutation();