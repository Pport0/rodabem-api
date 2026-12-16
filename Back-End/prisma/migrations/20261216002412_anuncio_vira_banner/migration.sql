/*
  Warnings:

  - You are about to drop the column `chamada` on the `anuncios` table. All the data in the column will be lost.
  - Added the required column `textoAlternativo` to the `anuncios` table without a default value. This is not possible if the table is not empty.
  - Made the column `imagemUrl` on table `anuncios` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterTable
ALTER TABLE "anuncios" DROP COLUMN "chamada",
ADD COLUMN     "textoAlternativo" TEXT NOT NULL,
ALTER COLUMN "imagemUrl" SET NOT NULL;
