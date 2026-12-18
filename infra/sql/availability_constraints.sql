-- BR-06: a doctor can never have two overlapping active appointments.
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE appointments
  ADD CONSTRAINT appointments_no_overlap
  EXCLUDE USING gist (
    "doctorId" WITH =,
    tstzrange("startsAt", "endsAt", '[)') WITH &&
  )
  WHERE (status IN ('HELD','BOOKED','ACCEPTED','SCHEDULED','IN_PROGRESS'));

ALTER TABLE appointments
  ADD CONSTRAINT appointments_time_order CHECK ("endsAt" > "startsAt");