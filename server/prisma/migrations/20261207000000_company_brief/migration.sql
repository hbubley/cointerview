-- CreateEnum
CREATE TYPE "company_brief_status" AS ENUM ('NOT_STARTED', 'WRITING', 'READY', 'FAILED');

-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "brief" JSONB,
ADD COLUMN     "brief_error" TEXT,
ADD COLUMN     "brief_status" "company_brief_status" NOT NULL DEFAULT 'NOT_STARTED';

