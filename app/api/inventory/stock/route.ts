import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { resolveInventoryProductId } from "@/lib/inventory-products"
import { InventoryProductResolutionError } from "@/lib/inventory-product-resolution"

export async function GET(req: Request) {
  try {
    const requestUrl = new URL(req.url)
    const history = requestUrl.searchParams.get("history")
    if (history === "true") {
      const date = requestUrl.searchParams.get("date")
      const from = requestUrl.searchParams.get("from")
      const to = requestUrl.searchParams.get("to")
      const start = from || date
      const end = to || date
      const inventories = await prisma.inventory.findMany({
        where: {
          type: "stock",
          ...(start && end ? {
            OR: [
              { date: { gte: new Date(`${start}T00:00:00.000Z`), lte: new Date(`${end}T23:59:59.999Z`) } },
              { rangeFrom: { lte: new Date(`${end}T23:59:59.999Z`) }, rangeTo: { gte: new Date(`${start}T00:00:00.000Z`) } },
            ],
          } : {}),
        },
        orderBy: { createdAt: "desc" },
        include: { stocks: true },
      })

      return NextResponse.json(inventories.map((inventory) => ({
        id: inventory.id,
        date: inventory.date,
        rangeFrom: inventory.rangeFrom,
        rangeTo: inventory.rangeTo,
        companyName: inventory.stocks[0]?.companyName ?? "",
        repName: inventory.stocks[0]?.repName ?? "",
        total: inventory.total,
        amountPaid: inventory.amountPaid,
        balance: Math.max(inventory.total - inventory.amountPaid, 0),
        approvalStatus: (inventory as any).approvalStatus ?? "approved",
      })));
    }

    const stockModel = (prisma as any).inventoryStock || (prisma as any).inventoryStockItem
    const inventoryStocks = stockModel
      ? await stockModel.findMany({
          where: {
            inventory: {
              OR: [
                { approvalStatus: "approved" },
                { approvalStatus: null },
                { approvalStatus: { isSet: false } },
              ],
            },
          },
          orderBy: { createdAt: "desc" },
          select: {
            productName: true,
            productId: true,
            costPrice: true,
            cartonCostPrice: true,
            packCostPrice: true,
            pcsCostPrice: true,
            packSalesPrice: true,
            pcsSalesPrice: true,
            cartonSalesPrice: true,
            wholesaleCartonSalesPrice: true,
            wholesalePackSalesPrice: true,
            wholesalePcsSalesPrice: true,
            carton: true,
            cartonQty: true,
            packsPerCarton: true,
            packQty: true,
            pcsCount: true,
            totalPcs: true,
          },
        })
      : []

    const latestByProduct = new Map<
      string,
      {
        productName: string
        productId?: string
        costPrice?: number
        cartonCostPrice?: number
        packCostPrice?: number
        pcsCostPrice?: number
        packSalesPrice?: number
        pcsSalesPrice?: number
        cartonSalesPrice?: number
        wholesaleCartonSalesPrice?: number
        wholesalePackSalesPrice?: number
        wholesalePcsSalesPrice?: number
        totalPcs?: number
        packsPerCarton?: number
        pcsCount?: number
        cheapestRecentPcsCostPrice?: number
        recentPcsCostPrices?: number[]
      }
    >()
    const recentCostsByProduct = new Map<string, number[]>()
    const recentEntriesSeenByProduct = new Map<string, number>()

    inventoryStocks.forEach((stock: any) => {
      const productKey = typeof stock?.productName === "string" ? stock.productName.trim().toLowerCase() : ""
      if (productKey && !latestByProduct.has(productKey)) {
        latestByProduct.set(productKey, {
          productName: stock.productName,
          productId: stock.productId ?? undefined,
          costPrice: stock.costPrice ?? undefined,
          cartonCostPrice: stock.cartonCostPrice ?? undefined,
          packCostPrice: stock.packCostPrice ?? undefined,
          pcsCostPrice: stock.pcsCostPrice ?? (stock.totalPcs && stock.totalPcs > 0 && stock.costPrice != null ? stock.costPrice / stock.totalPcs : undefined),
          packSalesPrice: stock.packSalesPrice ?? undefined,
          pcsSalesPrice: stock.pcsSalesPrice ?? undefined,
          cartonSalesPrice: stock.cartonSalesPrice ?? undefined,
          wholesaleCartonSalesPrice: stock.wholesaleCartonSalesPrice ?? undefined,
          wholesalePackSalesPrice: stock.wholesalePackSalesPrice ?? undefined,
          wholesalePcsSalesPrice: stock.wholesalePcsSalesPrice ?? undefined,
          totalPcs: stock.totalPcs ?? undefined,
          packsPerCarton: stock.packsPerCarton ?? undefined,
          pcsCount: stock.pcsCount ?? undefined,
        })
      }

      if (productKey) {
        const entriesSeen = recentEntriesSeenByProduct.get(productKey) ?? 0
        if (entriesSeen >= 3) return
        recentEntriesSeenByProduct.set(productKey, entriesSeen + 1)
        const recentCosts = recentCostsByProduct.get(productKey) ?? []
        const totalPcs = Number(stock.totalPcs) > 0
          ? Number(stock.totalPcs)
          : (Number(stock.cartonQty) || 0) * (Number(stock.packsPerCarton) || 1) * (Number(stock.pcsCount) || 1)
            + (Number(stock.packQty) || 0) * (Number(stock.pcsCount) || 1)
            + (Number(stock.pcsQty) || 0)
        const pcsCost = Number(stock.pcsCostPrice) > 0
          ? Number(stock.pcsCostPrice)
          : Number(stock.costPrice) > 0 && totalPcs > 0
            ? Number(stock.costPrice) / totalPcs
            : 0
        if (pcsCost > 0 && Number.isFinite(pcsCost)) recentCosts.push(Number(pcsCost.toFixed(2)))
        recentCostsByProduct.set(productKey, recentCosts)
      }
    })

    const products = Array.from(latestByProduct.entries()).map(([key, product]) => {
      const recentPcsCostPrices = recentCostsByProduct.get(key) ?? []
      return {
        ...product,
        recentPcsCostPrices,
        cheapestRecentPcsCostPrice: recentPcsCostPrices.length ? Math.min(...recentPcsCostPrices) : undefined,
      }
    })
    return NextResponse.json(products)
  } catch (error) {
    console.error(error)
    return NextResponse.json([], { status: 200 })
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json()
    const { date, rows } = body
    const source = body.source === "count" ? "count" : "stock"
    const session = await auth()
    const role = session?.user?.role?.trim().toLowerCase()
    const localSyncId = typeof body.localSyncId === "string" ? body.localSyncId : undefined

    if (localSyncId) {
      const existing = await prisma.inventory.findUnique({ where: { localSyncId }, select: { id: true } })
      if (existing) return NextResponse.json({ id: existing.id, alreadySynced: true })
    }

    if (!Array.isArray(rows) || rows.length === 0) {
      return NextResponse.json({ error: "No rows provided" }, { status: 400 })
    }

    if (source === "count") {
      if (role !== "admin" && role !== "staff") {
        return NextResponse.json({ error: "Admin or staff access required" }, { status: 403 })
      }
      const names = rows.map((row: any) => String(row.productName || "").trim())
      if (names.some((name) => !name)) {
        return NextResponse.json({ error: "Every stock row must select a product" }, { status: 400 })
      }
      for (const row of rows) {
        const carton = Boolean(row.carton)
        const pack = Boolean(row.pack)
        const cartonQty = carton ? Number(row.cartonQty) : 0
        const packsPerCarton = carton ? Number(row.packsPerCarton) : 1
        const packQty = pack ? Number(row.packQty) : 0
        const pcsCount = carton || pack ? Number(row.pcsCount) : 1
        const pcsQty = row.pcsQty === "" || row.pcsQty == null ? 0 : Number(row.pcsQty)
        const totalPcs = cartonQty * packsPerCarton * pcsCount + packQty * pcsCount + pcsQty
        const costPrice = Number(row.costPrice)
        const hasSalesPrice = [
          carton && Number(row.cartonSalesPrice) > 0,
          pack && Number(row.packSalesPrice) > 0,
          Number(row.pcsSalesPrice) > 0,
        ].some(Boolean)
        if (
          !Number.isSafeInteger(totalPcs) || totalPcs <= 0
          || (carton && (!Number.isSafeInteger(cartonQty) || cartonQty <= 0 || !Number.isSafeInteger(packsPerCarton) || packsPerCarton <= 0 || !Number.isSafeInteger(pcsCount) || pcsCount <= 0))
          || (pack && (!Number.isSafeInteger(packQty) || packQty <= 0 || !Number.isSafeInteger(pcsCount) || pcsCount <= 0))
          || !Number.isSafeInteger(pcsQty) || pcsQty < 0
          || !Number.isFinite(costPrice) || costPrice < 0
          || !hasSalesPrice
        ) {
          return NextResponse.json({ error: `Stock details are invalid for "${row.productName}"` }, { status: 400 })
        }
      }

      let uncategorized = await prisma.category.findUnique({ where: { name: "Uncategorized" } })
      if (!uncategorized) {
        uncategorized = await prisma.category.create({ data: { name: "Uncategorized" } })
      }
      for (const name of names) {
        const existing = await prisma.product.findFirst({
          where: { name: { equals: name, mode: "insensitive" } },
          select: { id: true, name: true, price: true },
        })
        if (!existing) {
          await prisma.product.create({
            data: {
              name,
              categoryId: uncategorized.id,
              price: 0,
              activeIngredientIds: [],
              healthConcernIds: [],
            },
          })
        }
      }
    }

    const productIds = await Promise.all(rows.map((row: any) =>
      resolveInventoryProductId(row.productName, row.productId)))
    const amountPaid = Number(body.amountPaid) || 0
    const total = rows.reduce((sum: number, row: any) => sum + (Number(row.costPrice) || 0), 0)
    const stock = await prisma.inventory.create({
      data: {
        type: "stock",
        ...(localSyncId ? { localSyncId } : {}),
        approvalStatus: source === "count" && role !== "admin" ? "pending" : "approved",
        createdById: session?.user?.id ?? undefined,
        staffName: session?.user?.name ?? undefined,
        date: date?.date ? new Date(date.date) : undefined,
        rangeFrom: date?.from ? new Date(date.from) : undefined,
        rangeTo: date?.to ? new Date(date.to) : undefined,
        total,
        amountPaid,
        stocks: {
          create: rows.map((row: any, index: number) => {
            const carton = Boolean(row.carton)
            const pack = Boolean(row.pack)
            const cartonQty = carton && row.cartonQty !== "" && row.cartonQty !== undefined && row.cartonQty !== null ? Number(row.cartonQty) : undefined
            const packsPerCarton = carton && row.packsPerCarton !== "" && row.packsPerCarton !== undefined && row.packsPerCarton !== null ? Number(row.packsPerCarton) : undefined
            const pcsCount = (carton || pack) && row.pcsCount !== "" && row.pcsCount !== undefined && row.pcsCount !== null ? Number(row.pcsCount) : undefined
            const packQty = pack && row.packQty !== "" && row.packQty !== undefined && row.packQty !== null
              ? Number(row.packQty)
              : (pack && row.qty !== "" && row.qty !== undefined && row.qty !== null ? Number(row.qty) : undefined)
            const cQty = cartonQty || 0
            const ppc = packsPerCarton || 1
            const pCount = pcsCount || 1
            const pkQty = packQty || 0
            const costPrice = row.costPrice === "" || row.costPrice === undefined ? undefined : Number(row.costPrice)
            const pcQty = row.pcsQty === "" || row.pcsQty === undefined || row.pcsQty === null
              ? undefined
              : Number(row.pcsQty)

            const cartonPieces = carton ? cQty * ppc * pCount : 0
            const packPieces = pack ? pkQty * pCount : 0
            const loosePieces = pcQty || 0
            const calculatedTotalPcs = cartonPieces + packPieces + loosePieces
            const enteredTotalPcs = row.totalPcs === "" || row.totalPcs === undefined || row.totalPcs === null ? 0 : Number(row.totalPcs)
            const totalPieces = (carton || pack || (pcQty || 0) > 0) ? calculatedTotalPcs : enteredTotalPcs

            const totalPacks = (carton ? cQty * ppc : 0) + (pack ? pkQty : 0)
            const costPerPack = pack && costPrice !== undefined && totalPacks > 0 ? costPrice / totalPacks : undefined
            const costPerPiece = costPrice !== undefined && totalPieces > 0 ? costPrice / totalPieces : undefined
            const costPerCarton = carton && costPerPack !== undefined && cQty > 0 ? costPerPack * ppc : undefined
            const retailMarkup = 1.3
            const wholesaleMarkup = 1.1
            const isWs = Boolean(row.wholesale)

            const rawRetailCarton = carton && row.retailCartonSalesPrice !== "" && row.retailCartonSalesPrice !== undefined
              ? Number(row.retailCartonSalesPrice)
              : (carton && !isWs && row.cartonSalesPrice !== "" && row.cartonSalesPrice !== undefined ? Number(row.cartonSalesPrice) : undefined)

            const rawRetailPack = pack && row.retailPackSalesPrice !== "" && row.retailPackSalesPrice !== undefined
              ? Number(row.retailPackSalesPrice)
              : (pack && !isWs && row.packSalesPrice !== "" && row.packSalesPrice !== undefined ? Number(row.packSalesPrice) : undefined)

            const rawRetailPcs = row.retailPcsSalesPrice !== "" && row.retailPcsSalesPrice !== undefined
              ? Number(row.retailPcsSalesPrice)
              : (!isWs && row.pcsSalesPrice !== "" && row.pcsSalesPrice !== undefined ? Number(row.pcsSalesPrice) : undefined)

            const rawWholesaleCarton = carton && row.wholesaleCartonSalesPrice !== "" && row.wholesaleCartonSalesPrice !== undefined
              ? Number(row.wholesaleCartonSalesPrice)
              : (carton && isWs && row.cartonSalesPrice !== "" && row.cartonSalesPrice !== undefined ? Number(row.cartonSalesPrice) : undefined)

            const rawWholesalePack = pack && row.wholesalePackSalesPrice !== "" && row.wholesalePackSalesPrice !== undefined
              ? Number(row.wholesalePackSalesPrice)
              : (pack && isWs && row.packSalesPrice !== "" && row.packSalesPrice !== undefined ? Number(row.packSalesPrice) : undefined)

            const rawWholesalePcs = row.wholesalePcsSalesPrice !== "" && row.wholesalePcsSalesPrice !== undefined
              ? Number(row.wholesalePcsSalesPrice)
              : (isWs && row.pcsSalesPrice !== "" && row.pcsSalesPrice !== undefined ? Number(row.pcsSalesPrice) : undefined)

            const cartonSalesPrice = carton ? (rawRetailCarton ?? (costPerCarton !== undefined ? Number((costPerCarton * retailMarkup).toFixed(2)) : undefined)) : undefined
            const finalPackSalesPrice = pack ? (rawRetailPack ?? (costPerPack !== undefined ? Number((costPerPack * retailMarkup).toFixed(2)) : undefined)) : undefined
            const finalPcsSalesPrice = rawRetailPcs ?? (costPerPiece !== undefined ? Number((costPerPiece * retailMarkup).toFixed(2)) : undefined)

            const wholesaleCartonSalesPrice = carton ? (rawWholesaleCarton ?? (costPerCarton !== undefined ? Number((costPerCarton * wholesaleMarkup).toFixed(2)) : undefined)) : undefined
            const wholesalePackSalesPrice = pack ? (rawWholesalePack ?? (costPerPack !== undefined ? Number((costPerPack * wholesaleMarkup).toFixed(2)) : undefined)) : undefined
            const wholesalePcsSalesPrice = rawWholesalePcs ?? (costPerPiece !== undefined ? Number((costPerPiece * wholesaleMarkup).toFixed(2)) : undefined)

            return {
              sn: row.sn === "" || row.sn === undefined ? undefined : Number(row.sn),
              productName: String(row.productName || ""),
              productId: productIds[index],
              companyName: body.companyName ? String(body.companyName) : undefined,
              repName: body.repName ? String(body.repName) : undefined,
              carton,
              cartonQty,
              packsPerCarton,
              pack,
              pcsCount,
              packQty,
              pcsQty: pcQty,
              totalPcs: totalPieces,
              qty: packQty,
              costPrice,
              cartonCostPrice: carton && costPerCarton !== undefined ? Number(costPerCarton.toFixed(2)) : undefined,
              packCostPrice: pack && costPerPack !== undefined ? Number(costPerPack.toFixed(2)) : undefined,
              cartonSalesPrice,
              packSalesPrice: finalPackSalesPrice,
              pcsSalesPrice: finalPcsSalesPrice,
              wholesaleCartonSalesPrice,
              wholesalePackSalesPrice,
              wholesalePcsSalesPrice,
              expiry: row.expiry ? new Date(`${row.expiry}T00:00:00.000Z`) : undefined,
            }
          }),
        },
      },
    })

    return NextResponse.json(stock)
  } catch (error) {
    if (error instanceof InventoryProductResolutionError)
      return NextResponse.json({ error: error.message }, { status: 400 })
    console.error(error)
    return NextResponse.json({ error: "Unable to save stock" }, { status: 500 })
  }
}
