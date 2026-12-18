-- CreateEnum
CREATE TYPE "SkinConcern" AS ENUM ('ACNE', 'PIGMENTATION', 'RASH', 'ITCHING', 'ECZEMA', 'PSORIASIS', 'FUNGAL_INFECTION', 'HAIR_LOSS', 'DANDRUFF', 'NAIL_PROBLEMS', 'MOLE_SPOT', 'OTHER');

-- CreateEnum
CREATE TYPE "AssessmentStatus" AS ENUM ('DRAFT', 'SUBMITTED');

-- AlterTable
ALTER TABLE "patient_profiles" ADD COLUMN     "allergies" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "dermatologicalHistory" TEXT,
ADD COLUMN     "medicalHistory" TEXT,
ADD COLUMN     "medications" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "photoKey" TEXT;

-- CreateTable
CREATE TABLE "skin_assessments" (
    "id" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "concerns" "SkinConcern"[],
    "otherConcern" TEXT,
    "questionnaireVersion" INTEGER NOT NULL DEFAULT 1,
    "answers" JSONB NOT NULL DEFAULT '{}',
    "status" "AssessmentStatus" NOT NULL DEFAULT 'DRAFT',
    "redFlags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "submittedAt" TIMESTAMP(3),
    "consultationId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "skin_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "skin_assessments_patientId_status_idx" ON "skin_assessments"("patientId", "status");

-- AddForeignKey
ALTER TABLE "skin_assessments" ADD CONSTRAINT "skin_assessments_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patient_profiles"("userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- A submitted assessment must carry its submission timestamp.
ALTER TABLE skin_assessments
  ADD CONSTRAINT submitted_has_timestamp
  CHECK (status <> 'SUBMITTED' OR "submittedAt" IS NOT NULL);