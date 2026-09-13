-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER', 'UNDISCLOSED');

-- AlterTable
ALTER TABLE "patients" ADD COLUMN     "age" INTEGER,
ADD COLUMN     "countryOfResidence" TEXT,
ADD COLUMN     "gender" "Gender";

