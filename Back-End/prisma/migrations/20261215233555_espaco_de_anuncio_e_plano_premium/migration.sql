-- CreateEnum
CREATE TYPE "EspacoAnuncio" AS ENUM ('HOME_RODAPE', 'FRETE_RESULTADO');

-- AlterTable
ALTER TABLE "usuarios" ADD COLUMN     "premium" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "anuncios" (
    "id" SERIAL NOT NULL,
    "espaco" "EspacoAnuncio" NOT NULL,
    "anunciante" TEXT NOT NULL,
    "chamada" TEXT NOT NULL,
    "imagemUrl" TEXT,
    "destinoUrl" TEXT,
    "ordem" INTEGER NOT NULL DEFAULT 0,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "vigenciaInicio" TIMESTAMP(3),
    "vigenciaFim" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "anuncios_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "anuncios_espaco_anunciante_key" ON "anuncios"("espaco", "anunciante");
