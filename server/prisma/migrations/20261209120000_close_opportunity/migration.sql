-- CreateEnum
CREATE TYPE "opportunity_status" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "close_outcome" AS ENUM ('REJECTED', 'NO_RESPONSE', 'WITHDREW', 'OFFER_DECLINED', 'OFFER_ACCEPTED', 'OTHER');

-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "close_notes" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "close_outcome" "close_outcome",
ADD COLUMN     "closed_at" TIMESTAMP(3),
ADD COLUMN     "nudge_snoozed_until" TIMESTAMP(3),
ADD COLUMN     "stage_changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "status" "opportunity_status" NOT NULL DEFAULT 'OPEN';


-- Backfill: the best guess for when existing cards last moved is their last edit.
UPDATE "companies" SET "stage_changed_at" = "updated_at";

-- Cards already in the old "Closed" column become closed opportunities (how far they got wasn't recorded).
UPDATE "companies"
SET "status" = 'CLOSED', "closed_at" = "updated_at", "close_outcome" = 'OTHER'
WHERE "stage" = 'CLOSED';
