-- CreateEnum
CREATE TYPE "ChatMessageKind" AS ENUM ('TEXT', 'IMAGE', 'DOCUMENT', 'IMAGE_REQUEST');

-- CreateTable
CREATE TABLE "chat_attachments" (
    "id" UUID NOT NULL,
    "consultationId" UUID NOT NULL,
    "uploaderId" UUID NOT NULL,
    "storageKey" TEXT NOT NULL,
    "thumbnailKey" TEXT,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "width" INTEGER,
    "height" INTEGER,
    "sha256" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "chat_messages" (
    "id" UUID NOT NULL,
    "consultationId" UUID NOT NULL,
    "senderId" UUID NOT NULL,
    "senderRole" "Role" NOT NULL,
    "kind" "ChatMessageKind" NOT NULL,
    "body" TEXT,
    "attachmentId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chat_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "chat_attachments_consultationId_idx" ON "chat_attachments"("consultationId");

-- CreateIndex
CREATE UNIQUE INDEX "chat_attachments_consultationId_sha256_key" ON "chat_attachments"("consultationId", "sha256");

-- CreateIndex
CREATE INDEX "chat_messages_consultationId_createdAt_idx" ON "chat_messages"("consultationId", "createdAt");

-- AddForeignKey
ALTER TABLE "chat_attachments" ADD CONSTRAINT "chat_attachments_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "consultations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "consultations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "chat_attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION prevent_chat_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'chat messages are append-only (clinical record)';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS chat_messages_append_only ON chat_messages;
CREATE TRIGGER chat_messages_append_only
  BEFORE UPDATE OR DELETE ON chat_messages
  FOR EACH ROW EXECUTE FUNCTION prevent_chat_mutation();