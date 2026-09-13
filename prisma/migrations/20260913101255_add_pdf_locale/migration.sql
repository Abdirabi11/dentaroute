-- CreateEnum
CREATE TYPE "Locale" AS ENUM ('EN', 'TR', 'AR');

-- AlterTable
ALTER TABLE "treatment_plans" ADD COLUMN     "pdfLocale" "Locale" NOT NULL DEFAULT 'EN';
