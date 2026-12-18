-- CreateEnum
CREATE TYPE "SkinImageKind" AS ENUM ('FRONT', 'SIDE', 'CLOSE_UP', 'OTHER');

-- CreateEnum
CREATE TYPE "SkinImageStatus" AS ENUM ('READY', 'DELETED');

-- CreateTable
CREATE TABLE "skin_images" (
    "id" UUID NOT NULL,
    "assessmentId" UUID NOT NULL,
    "patientId" UUID NOT NULL,
    "kind" "SkinImageKind" NOT NULL,
    "status" "SkinImageStatus" NOT NULL DEFAULT 'READY',
    "originalKey" TEXT NOT NULL,
    "thumbnailKey" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "thumbWidth" INTEGER NOT NULL,
    "thumbHeight" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "skin_images_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "skin_images_assessmentId_status_idx" ON "skin_images"("assessmentId", "status");

-- CreateIndex
CREATE INDEX "skin_images_patientId_idx" ON "skin_images"("patientId");

-- CreateIndex
CREATE UNIQUE INDEX "skin_images_assessmentId_sha256_key" ON "skin_images"("assessmentId", "sha256");

-- AddForeignKey
ALTER TABLE "skin_images" ADD CONSTRAINT "skin_images_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "skin_assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skin_images" ADD CONSTRAINT "skin_images_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patient_profiles"("userId") ON DELETE CASCADE ON UPDATE CASCADE;
