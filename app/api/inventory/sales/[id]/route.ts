import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { findUnknownInventorySaleProducts, getPreviouslyStockedOrSoldProductNames } from "@/lib/inventory-sales-validation"

const optionalNumber = (value: unknown) => value === "" || value == null ? undefined : Number(value)
const optionalString = (value: unknown) => value == null || value === "" ? undefined : String(value).trim() || undefined

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[a-f\d]{24}$/i.test(id)) return NextResponse.json({ error: "Invalid sales id" }, { status: 400 })
  const inventory = await prisma.inventory.findUnique({ where: { id }, include: { sales: true } })
  if (!inventory || inventory.type !== "sale") return NextResponse.json({ error: "Sales record not found" }, { status: 404 })
  return NextResponse.json(inventory)
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth()
    if (session?.user?.role !== "admin") return NextResponse.json({ error: "Admin access required" }, { status: 403 })
    const { id } = await params
    if (!/^[a-f\d]{24}$/i.test(id)) return NextResponse.json({ error: "Invalid sales id" }, { status: 400 })
    const body = await request.json()
    const sections = Array.isArray(body.sections) ? body.sections : []
    const rows = Array.isArray(body.rows)
      ? body.rows
      : sections.flatMap((section: any) => Array.isArray(section.rows)
        ? section.rows.map((row: any) => ({ ...row, customerName: row.customerName || section.customerName }))
        : [])
    if (!rows.length) return NextResponse.json({ error: "No rows provided" }, { status: 400 })
    const allowedNames = await getPreviouslyStockedOrSoldProductNames()
    const unknown = findUnknownInventorySaleProducts(rows, allowedNames)
    if (unknown.length)
      return NextResponse.json({ error: `Only previously stocked or sold products can be sold. Unknown product(s): ${unknown.join(", ")}` }, { status: 400 })

    const payment = sections[0] ?? body

    const inventory = await prisma.inventory.update({
      where: { id },
      data: {
        staffId: optionalString(sections[0]?.staffId ?? body.staffId),
        staffName: optionalString(sections[0]?.staffName ?? body.staffName),
        date: body.date?.date ? new Date(body.date.date) : undefined,
        rangeFrom: body.date?.from ? new Date(body.date.from) : undefined,
        rangeTo: body.date?.to ? new Date(body.date.to) : undefined,
        paymentMethod: payment.paymentMethod || undefined,
        cashPaid: payment.cashPaid === undefined ? undefined : Number(payment.cashPaid),
        posPayment: payment.posPayment === undefined ? undefined : Number(payment.posPayment),
        change: payment.change === undefined ? undefined : Number(payment.change),
        sales: {
          deleteMany: {},
          create: rows.map((row: any) => ({
            sn: optionalNumber(row.sn),
            customerSn: optionalNumber(row.customerSn),
            customerName: row.customerName || body.customerName || undefined,
            productName: String(row.productName || ""),
            carton: Boolean(row.carton),
            cartonQty: optionalNumber(row.cartonQty),
            packsPerCarton: optionalNumber(row.packsPerCarton),
            pack: Boolean(row.pack),
            wholesale: Boolean(row.wholesale),
            pcsCount: optionalNumber(row.pcsCount),
            packQty: optionalNumber(row.packQty),
            pcsQty: optionalNumber(row.pcsQty),
            totalPcs: optionalNumber(row.totalPcs),
            qty: optionalNumber(row.qty),
            costPrice: optionalNumber(row.costPrice),
            packSalesPrice: optionalNumber(row.salesPrice ?? row.packSalesPrice),
            pcsSalesPrice: optionalNumber(row.salesPrice ?? row.pcsSalesPrice),
            price: optionalNumber(row.salesPrice ?? row.price),
            total: optionalNumber(row.total),
          })),
        },
      },
      include: { sales: true },
    })
    return NextResponse.json(inventory)
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: "Unable to update sales" }, { status: 500 })
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await auth()
    if (session?.user?.role !== "admin") return NextResponse.json({ error: "Admin access required" }, { status: 403 })
    const { id } = await params
    if (!/^[a-f\d]{24}$/i.test(id)) return NextResponse.json({ error: "Invalid sales id" }, { status: 400 })

    const existing = await prisma.inventory.findUnique({ where: { id }, select: { id: true, type: true } })
    if (!existing || existing.type !== "sale") return NextResponse.json({ error: "Sales record not found" }, { status: 404 })

    await prisma.inventorySale.deleteMany({ where: { inventoryId: id } })
    await prisma.inventory.delete({ where: { id } })
    return NextResponse.json({ deleted: true })
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: "Unable to delete sales" }, { status: 500 })
  }
}
