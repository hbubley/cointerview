-- CreateEnum
CREATE TYPE "calendar_connection_status" AS ENUM ('CONNECTED', 'NEEDS_RECONNECT');

-- CreateEnum
CREATE TYPE "calendar_link_state" AS ENUM ('NOT_LINKED', 'LINKED', 'CANCELLED_IN_GOOGLE');

-- AlterTable
ALTER TABLE "interviews" ADD COLUMN     "calendar_state" "calendar_link_state" NOT NULL DEFAULT 'NOT_LINKED',
ADD COLUMN     "google_calendar_id" TEXT,
ADD COLUMN     "google_event_id" TEXT;

-- CreateTable
CREATE TABLE "calendar_connections" (
    "user_id" UUID NOT NULL,
    "google_email" TEXT NOT NULL,
    "refresh_token_enc" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "calendar_id" TEXT NOT NULL DEFAULT 'primary',
    "status" "calendar_connection_status" NOT NULL DEFAULT 'CONNECTED',
    "last_error" TEXT,
    "connected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_synced_at" TIMESTAMP(3),

    CONSTRAINT "calendar_connections_pkey" PRIMARY KEY ("user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "interviews_user_id_google_event_id_key" ON "interviews"("user_id", "google_event_id");

-- AddForeignKey
ALTER TABLE "calendar_connections" ADD CONSTRAINT "calendar_connections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

