import { readFile } from "node:fs/promises";
import nextEnv from "@next/env";
import { PrismaClient } from "@prisma/client";

nextEnv.loadEnvConfig(process.cwd());

const inputIndex = process.argv.indexOf("--input");
const inputPath = inputIndex >= 0 ? process.argv[inputIndex + 1] : undefined;
const applyChanges = process.argv.includes("--apply");

if (!inputPath) {
  throw new Error("Provide the curated match file with --input <path>. Changes are dry-run unless --apply is passed.");
}
if (!process.env.MONGODB_URL) {
  throw new Error("MONGODB_URL must be configured before merging inventory products.");
}

const matchFile = JSON.parse(await readFile(inputPath, "utf8"));
const matches = matchFile.products?.filter((product) => product.status === "Matched") ?? [];
if (!matches.length) throw new Error("The match file contains no confirmed products.");

for (const match of matches) {
  if (!match.shopProductName?.trim() || !/^[a-f\d]{24}$/i.test(match.webProductId ?? "")) {
    throw new Error(`Invalid confirmed match for "${match.shopProductName ?? "(unnamed)"}".`);
  }
}

const prisma = new PrismaClient();
const byWebProduct = new Map();
for (const match of matches) {
  const group = byWebProduct.get(match.webProductId) ?? [];
  group.push(match);
  byWebProduct.set(match.webProductId, group);
}

const productDataFromWebProduct = (product, match, price) => ({
  name: match.shopProductName.trim(),
  webName: product.webName ?? product.name,
  webPrice: product.webPrice ?? product.price,
  mergedFromWebProductId: product.id,
  description: product.description,
  categoryId: product.categoryId,
  activeIngredientIds: product.activeIngredientIds,
  scarce: product.scarce,
  for: product.for,
  brandId: product.brandId,
  price,
  healthConcernIds: product.healthConcernIds,
  images: product.images,
  regulatoryClassification: product.regulatoryClassification,
  requiresPrescription: product.requiresPrescription,
  weight: product.weight,
  numberPcs: product.numberPcs,
  form: product.form,
});

async function getShopPrice(name) {
  const latestStock = await prisma.inventoryStock.findFirst({
    where: { productName: { equals: name, mode: "insensitive" } },
    orderBy: { createdAt: "desc" },
    select: { pcsSalesPrice: true },
  });
  return latestStock?.pcsSalesPrice ?? undefined;
}

async function linkInventoryRows(name, productId) {
  const where = { productName: { equals: name, mode: "insensitive" } };
  const [stocks, sales] = await Promise.all([
    prisma.inventoryStock.findMany({ where, select: { id: true, productId: true } }),
    prisma.inventorySale.findMany({ where, select: { id: true, productId: true } }),
  ]);
  const conflicts = [...stocks, ...sales].filter((row) => row.productId && row.productId !== productId);
  if (conflicts.length) {
    throw new Error(`Inventory rows for "${name}" are already linked to a different Product (${conflicts.length} row(s)).`);
  }
  if (!applyChanges) return { stockCount: stocks.length, saleCount: sales.length };

  await Promise.all([
    prisma.inventoryStock.updateMany({ where, data: { productId } }),
    prisma.inventorySale.updateMany({ where, data: { productId } }),
  ]);
  return { stockCount: stocks.length, saleCount: sales.length };
}

try {
  const totals = { products: 0, stockRows: 0, saleRows: 0, extraProducts: 0 };
  for (const [webProductId, group] of byWebProduct) {
    const source = await prisma.product.findUnique({ where: { id: webProductId } });
    if (!source) throw new Error(`Web Product ${webProductId} was not found.`);

    for (const [index, match] of group.entries()) {
      const shopName = match.shopProductName.trim();
      const shopPrice = await getShopPrice(shopName);
      let target;
      if (index === 0) {
        target = source;
        if (applyChanges) {
          target = await prisma.product.update({
            where: { id: source.id },
            data: {
              name: shopName,
              webName: source.webName ?? source.name,
              webPrice: source.webPrice ?? source.price,
              ...(shopPrice === undefined ? {} : { price: shopPrice }),
            },
            select: { id: true },
          });
        }
      } else {
        target = await prisma.product.findFirst({
          where: {
            mergedFromWebProductId: webProductId,
            name: { equals: shopName, mode: "insensitive" },
          },
          select: { id: true },
        });
        if (target && applyChanges) {
          target = await prisma.product.update({
            where: { id: target.id },
            data: {
              name: shopName,
              webName: source.webName ?? source.name,
              webPrice: source.webPrice ?? source.price,
              ...(shopPrice === undefined ? {} : { price: shopPrice }),
            },
            select: { id: true },
          });
        }
        if (!target && applyChanges) {
          const created = await prisma.product.create({
            data: productDataFromWebProduct(
              source,
              match,
              shopPrice ?? source.webPrice ?? source.price,
            ),
            select: { id: true },
          });
          target = created;
          totals.extraProducts += 1;
        }
        if (!target && !applyChanges) totals.extraProducts += 1;
      }

      const linked = await linkInventoryRows(shopName, target?.id ?? source.id);
      totals.products += 1;
      totals.stockRows += linked.stockCount;
      totals.saleRows += linked.saleCount;
    }
  }

  const mode = applyChanges ? "Applied" : "Dry run";
  console.log(`${mode}: ${totals.products} confirmed shop products; ${totals.extraProducts} separate Products for duplicate web matches; ${totals.stockRows} stock rows and ${totals.saleRows} sale rows linked.`);
  if (!applyChanges) console.log("No database changes were made. Add --apply to write these links and product updates.");
} finally {
  await prisma.$disconnect();
}
