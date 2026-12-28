import { prisma } from "@/lib/prisma"

export const normalizeInventoryProductName = (name: unknown) =>
  String(name ?? "").replace(/\s+/g, " ").trim().toLowerCase()

export async function getPreviouslyStockedOrSoldProductNames() {
  const [stocked, sold] = await Promise.all([
    prisma.inventoryStock.findMany({ select: { productName: true } }),
    prisma.inventorySale.findMany({ select: { productName: true } }),
  ])

  const names = new Set<string>()
  for (const row of [...stocked, ...sold]) {
    const name = normalizeInventoryProductName(row.productName)
    if (name) names.add(name)
  }
  return names
}

export function findUnknownInventorySaleProducts(rows: unknown[], allowedNames: Set<string>) {
  const unknown = new Set<string>()
  for (const value of rows) {
    if (!value || typeof value !== "object") continue
    const productName = typeof (value as { productName?: unknown }).productName === "string"
      ? (value as { productName: string }).productName
      : ""
    const normalized = normalizeInventoryProductName(productName)
    if (normalized && !allowedNames.has(normalized))
      unknown.add(productName.trim())
  }
  return [...unknown]
}
