-- A submitted assessment must carry its submission timestamp.
ALTER TABLE skin_assessments
  ADD CONSTRAINT submitted_has_timestamp
  CHECK (status <> 'SUBMITTED' OR "submittedAt" IS NOT NULL);