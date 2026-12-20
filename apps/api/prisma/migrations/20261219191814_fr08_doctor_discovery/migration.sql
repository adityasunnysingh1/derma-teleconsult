CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateEnum
CREATE TYPE "DoctorGender" AS ENUM ('MALE', 'FEMALE', 'OTHER');

-- AlterTable
ALTER TABLE "doctor_profiles" ADD COLUMN     "gender" "DoctorGender";

-- CreateIndex
CREATE INDEX "doctor_profiles_name_idx" ON "doctor_profiles" USING GIN ("name" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "doctor_profiles_specialization_idx" ON "doctor_profiles" USING GIN ("specialization" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "doctor_profiles_qualifications_idx" ON "doctor_profiles" USING GIN ("qualifications" gin_trgm_ops);
