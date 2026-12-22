-- AlterTable
ALTER TABLE "doctor_profiles" ADD COLUMN     "ratingAvg" DOUBLE PRECISION,
ADD COLUMN     "ratingCount" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "doctor_profiles_ratingAvg_ratingCount_name_idx" ON "doctor_profiles"("ratingAvg" DESC, "ratingCount" DESC, "name");

-- FR-29 (P7b): denormalized rating on doctor_profiles, kept correct by a trigger on reviews.
-- reviews/doctor_profiles both exist from earlier migrations, so APPENDING is order-safe.
-- The reviews append-only BEFORE trigger blocks explicit UPDATE/DELETE; cascaded deletes still
-- fire this AFTER trigger, so the aggregate stays consistent if moderation ever relaxes that.
CREATE OR REPLACE FUNCTION set_doctor_rating(p_doctor uuid) RETURNS void AS $$
BEGIN
  UPDATE doctor_profiles dp
     SET "ratingCount" = s.c,
         "ratingAvg"   = s.a
    FROM (SELECT COUNT(*)::int AS c, ROUND(AVG(rating)::numeric, 2) AS a
            FROM reviews WHERE "doctorId" = p_doctor) s
   WHERE dp."userId" = p_doctor;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION recompute_doctor_rating() RETURNS trigger AS $$
BEGIN
  IF TG_OP IN ('DELETE','UPDATE') THEN PERFORM set_doctor_rating(OLD."doctorId"); END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN PERFORM set_doctor_rating(NEW."doctorId"); END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Backfill existing rows (idempotent): doctors with reviews get true values; the rest keep 0/NULL.
UPDATE doctor_profiles dp
   SET "ratingCount" = s.c, "ratingAvg" = s.a
  FROM (SELECT "doctorId", COUNT(*)::int AS c, ROUND(AVG(rating)::numeric, 2) AS a
          FROM reviews GROUP BY "doctorId") s
 WHERE dp."userId" = s."doctorId";

DROP TRIGGER IF EXISTS reviews_recompute_rating ON reviews;
CREATE TRIGGER reviews_recompute_rating
  AFTER INSERT OR UPDATE OR DELETE ON reviews
  FOR EACH ROW EXECUTE FUNCTION recompute_doctor_rating();