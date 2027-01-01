import { prisma } from "@/lib/prisma"
import {
  InventoryProductResolutionError,
  resolveInventoryProductId as resolveProductId,
  type InventoryProductLookup,
} from "@/lib/inventory-product-resolution"
import { createInventorySaleRow } from "@/lib/inventory-sales-compat"

const lookup: InventoryProductLookup = {
  getProductById: (id) => prisma.product.findUnique({ where: { id }, select: { id: true } }),
  getLinkedProductIds: async (productName) => {
    const where = {
      productName: { equals: productName, mode: "insensitive" as const },
      productId: { not: null },
    }
    const [stocks, sales] = await Promise.all([
      prisma.inventoryStock.findMany({ where, select: { productId: true } }),
      prisma.inventorySale.findMany({ where, select: { productId: true } }),
    ])
    return [...stocks, ...sales]
      .map((row) => row.productId)
      .filter((id): id is string => Boolean(id))
  },
  getExactProductIds: async (productName) => {
    const products = await prisma.product.findMany({
      where: { name: { equals: productName, mode: "insensitive" } },
      select: { id: true },
    })
    return products.map((product) => product.id)
  },
}

export async function resolveInventoryProductId(productName: unknown, requestedProductId: unknown) {
  if (requestedProductId != null && typeof requestedProductId !== "string")
    throw new InventoryProductResolutionError("Product ID must be a string")
  return resolveProductId(
    typeof productName === "string" ? productName : "",
    typeof requestedProductId === "string" && requestedProductId.trim()
      ? requestedProductId.trim()
      : undefined,
    lookup,
  )
}

export async function createInventorySaleRows(rows: unknown[], customerName?: string) {
  return Promise.all(rows.map(async (value) => {
    const row = value && typeof value === "object" ? value as Record<string, unknown> : {}
    const productId = await resolveInventoryProductId(row.productName, row.productId)
    return createInventorySaleRow(value, customerName, productId)
  }))
}
