import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url)
    const withPrices = searchParams.get("withPrices") === "true"
    const catalogProductsPromise: Promise<Array<{
      id: string
      name: string
      price: number
      webPrice: number | null
      mergedFromWebProductId: string | null
    }>> = withPrices
      ? prisma.product.findMany({
          select: { id: true, name: true, price: true, webPrice: true, mergedFromWebProductId: true },
        })
      : Promise.resolve([])

    const [inventoryStocks, inventorySales, catalogProducts] = await Promise.all([
      prisma.inventoryStock.findMany({ select: { productName: true, productId: true } }),
      prisma.inventorySale.findMany({ select: { productName: true, productId: true, price: true } }),
      catalogProductsPromise,
    ])

    const productById = new Map<string, (typeof catalogProducts)[number]>(
      catalogProducts.map((product) => [product.id, product])
    )
    const canonicalName = (name: string, productId: string | null) =>
      (productId ? productById.get(productId)?.name : undefined)?.trim() || name.trim()

    if (withPrices) {
      const nameMap = new Map<string, { name: string; price?: number; productId?: string; imported?: boolean }>()

      for (const p of catalogProducts) {
        if (p.name?.trim()) {
          const key = p.name.trim().toLowerCase()
          const existing = nameMap.get(key)
          nameMap.set(key, {
            ...existing,
            name: p.name.trim(),
            price: p.price,
            productId: p.id,
            imported: Boolean(existing?.imported || p.webPrice != null || p.mergedFromWebProductId != null),
          })
        }
      }
      for (const s of inventorySales) {
        if (s.productName?.trim()) {
          const name = canonicalName(s.productName, s.productId)
          const key = name.toLowerCase()
          if (!nameMap.has(key)) {
            nameMap.set(key, { name, price: s.price ?? undefined, productId: s.productId ?? undefined })
          } else {
            const existing = nameMap.get(key)!
            if (s.productId) existing.productId = s.productId
            if (s.price != null && !existing.price) existing.price = s.price
          }
        }
      }
      for (const st of inventoryStocks) {
        if (st.productName?.trim()) {
          const name = canonicalName(st.productName, st.productId)
          const key = name.toLowerCase()
          if (!nameMap.has(key)) {
            nameMap.set(key, { name, productId: st.productId ?? undefined })
          } else if (st.productId) {
            nameMap.get(key)!.productId = st.productId
          }
        }
      }

      const list = Array.from(nameMap.values()).sort((a, b) => a.name.localeCompare(b.name))
      return NextResponse.json(list)
    }

    const inventoryNames = [...inventoryStocks, ...inventorySales]
      .map((row) => canonicalName(row.productName, row.productId))
    const names = Array.from(new Set(inventoryNames.filter((name) => name.length > 0))).sort()

    return NextResponse.json(names)
  } catch (error) {
    console.error(error)
    return NextResponse.json([], { status: 200 })
  }
}
