-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('ADMIN', 'SUPER_ADMIN');
-- CreateEnum
CREATE TYPE "AdminStatus" AS ENUM ('ACTIVE', 'SUSPENDED');
-- AlterTable
ALTER TABLE "admin_credentials" ADD COLUMN     "lastLoginAt" TIMESTAMP(3),
ADD COLUMN     "role" "AdminRole" NOT NULL DEFAULT 'ADMIN',
ADD COLUMN     "status" "AdminStatus" NOT NULL DEFAULT 'ACTIVE';
-- CreateTable
CREATE TABLE "admin_invites" (
    "id" UUID NOT NULL,
    "codeHash" TEXT NOT NULL,
    "role" "AdminRole" NOT NULL,
    "email" TEXT,
    "createdByUserId" UUID NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "usedByUserId" UUID,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "admin_invites_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "admin_invites_codeHash_key" ON "admin_invites"("codeHash");
-- CreateIndex
CREATE INDEX "admin_invites_expiresAt_idx" ON "admin_invites"("expiresAt");
-- CreateIndex
CREATE INDEX "admin_invites_createdByUserId_idx" ON "admin_invites"("createdByUserId");
-- CreateIndex
CREATE INDEX "admin_invites_usedByUserId_idx" ON "admin_invites"("usedByUserId");
