-- AlterTable
ALTER TABLE "appointments" ADD COLUMN     "followUpOfId" UUID,
ADD COLUMN     "reminderSentAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "appointments_followUpOfId_idx" ON "appointments"("followUpOfId");

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_followUpOfId_fkey" FOREIGN KEY ("followUpOfId") REFERENCES "appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
