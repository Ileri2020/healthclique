import { NextResponse } from "next/server"
import { prisma } from "@/lib/prisma"
import { findUnknownInventorySaleProducts, getPreviouslyStockedOrSoldProductNames } from "@/lib/inventory-sales-validation"
import { createInventorySaleRows } from "@/lib/inventory-products"
import { InventoryProductResolutionError } from "@/lib/inventory-product-resolution"
import { syncLocalSaleSections } from "@/lib/inventory-sales-compat"

const optionalString = (value: unknown) => value == null || value === "" ? undefined : String(value).trim() || undefined

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const localSaleId = typeof body.localSaleId === "string" ? body.localSaleId : ""
    const sections: Array<{
      rows: any[]
      customerName?: string
      paymentMethod?: string
      cashPaid?: number
      posPayment?: number
      change?: number
    }> = Array.isArray(body.sections)
      ? body.sections.filter((section: any) => Array.isArray(section.rows) && section.rows.length > 0)
      : []
    if (!localSaleId || !sections.length) {
      return NextResponse.json({ error: "A local sale ID and at least one sale row are required" }, { status: 400 })
    }
    const allowedNames = await getPreviouslyStockedOrSoldProductNames()
    const unknown = findUnknownInventorySaleProducts(sections.flatMap((section: any) => section.rows), allowedNames)
    if (unknown.length)
      return NextResponse.json({ error: `Only previously stocked or sold products can be synced. Unknown product(s): ${unknown.join(", ")}` }, { status: 400 })

    const synced = await syncLocalSaleSections(
      localSaleId,
      sections,
      (localSyncId) => prisma.inventory.findUnique({ where: { localSyncId }, select: { id: true } }),
      async (section, _index, localSyncId) => {
        const date = body.date
        const inventory = await prisma.inventory.create({
          data: {
            type: "sale",
            localSyncId,
            staffId: optionalString(body.staffId),
            staffName: optionalString(body.staffName),
            date: date?.date ? new Date(date.date) : undefined,
            rangeFrom: date?.from ? new Date(date.from) : undefined,
            rangeTo: date?.to ? new Date(date.to) : undefined,
            paymentMethod: section.paymentMethod || undefined,
            cashPaid: section.cashPaid === undefined ? undefined : Number(section.cashPaid),
            posPayment: section.posPayment === undefined ? undefined : Number(section.posPayment),
            change: section.change === undefined ? undefined : Number(section.change),
            sales: { create: await createInventorySaleRows(section.rows, section.customerName) },
          },
          select: { id: true },
        })
        return { id: inventory.id }
      },
    )

    return NextResponse.json({ synced })
  } catch (error) {
    if (error instanceof InventoryProductResolutionError)
      return NextResponse.json({ error: error.message }, { status: 400 })
    console.error("Local sales sync failed", error)
    return NextResponse.json({ error: "Unable to sync local sales" }, { status: 500 })
  }
}
