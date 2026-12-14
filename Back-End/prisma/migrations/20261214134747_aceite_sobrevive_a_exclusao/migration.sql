-- DropForeignKey
ALTER TABLE "aceites_termo" DROP CONSTRAINT "aceites_termo_userId_fkey";

-- AlterTable
ALTER TABLE "aceites_termo" ADD COLUMN     "excluidoEm" TIMESTAMP(3),
ADD COLUMN     "titularCpf" TEXT,
ADD COLUMN     "titularEmail" TEXT,
ADD COLUMN     "titularNome" TEXT,
ALTER COLUMN "userId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "aceites_termo_excluidoEm_idx" ON "aceites_termo"("excluidoEm");

-- AddForeignKey
ALTER TABLE "aceites_termo" ADD CONSTRAINT "aceites_termo_userId_fkey" FOREIGN KEY ("userId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;
