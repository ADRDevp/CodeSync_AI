-- CreateEnum
CREATE TYPE "InterviewType" AS ENUM ('CODE_ONLY', 'LIVE_VIDEO', 'PROCTORED_SCREEN');

-- AlterTable
ALTER TABLE "rooms" ADD COLUMN "interview_type" "InterviewType" NOT NULL DEFAULT 'LIVE_VIDEO';
