-- DropForeignKey
ALTER TABLE "aceites_termo" DROP CONSTRAINT "aceites_termo_termoId_fkey";

-- DropForeignKey
ALTER TABLE "lancamentos" DROP CONSTRAINT "lancamentos_caminhaoId_fkey";

-- DropForeignKey
ALTER TABLE "lancamentos" DROP CONSTRAINT "lancamentos_userId_fkey";

-- AlterTable
ALTER TABLE "aceites_termo" ALTER COLUMN "aceitoEm" SET DATA TYPE TIMESTAMP(3);

-- AlterTable
ALTER TABLE "lancamentos" ALTER COLUMN "data" SET DATA TYPE TIMESTAMP(3),
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMP(3),
ALTER COLUMN "updatedAt" DROP DEFAULT,
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMP(3);

-- AlterTable
ALTER TABLE "termos_uso" ALTER COLUMN "publicadoEm" SET DATA TYPE TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ArquivoEnviado" (
    "id" SERIAL NOT NULL,
    "publicId" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ArquivoEnviado_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ArquivoEnviado_publicId_key" ON "ArquivoEnviado"("publicId");

-- CreateIndex
CREATE INDEX "ArquivoEnviado_userId_idx" ON "ArquivoEnviado"("userId");

-- AddForeignKey
ALTER TABLE "ArquivoEnviado" ADD CONSTRAINT "ArquivoEnviado_userId_fkey" FOREIGN KEY ("userId") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aceites_termo" ADD CONSTRAINT "aceites_termo_termoId_fkey" FOREIGN KEY ("termoId") REFERENCES "termos_uso"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lancamentos" ADD CONSTRAINT "lancamentos_userId_fkey" FOREIGN KEY ("userId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lancamentos" ADD CONSTRAINT "lancamentos_caminhaoId_fkey" FOREIGN KEY ("caminhaoId") REFERENCES "Caminhao"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "lancamentos_caminhaoid_idx" RENAME TO "lancamentos_caminhaoId_idx";

-- RenameIndex
ALTER INDEX "lancamentos_userid_idx" RENAME TO "lancamentos_userId_idx";
