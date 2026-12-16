import { PrismaClient } from '@prisma/client';
import { seedAntt } from './seeds/antt.seed';
import { seedTermo } from './seeds/termo.seed';
import { seedAnuncios } from './seeds/anuncio.seed';

const prisma = new PrismaClient();

async function main() {
  await seedAntt();
  await seedTermo();
  await seedAnuncios();
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });