import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { mergeInventoryProductNames } from "@/lib/merge-inventory-products"

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await auth()
  if (session?.user?.role?.trim().toLowerCase() !== "admin") {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 })
  }
  const { id } = await params
  const pending = await prisma.pendingProductMerge.findUnique({ where: { id } })
  if (!pending) return NextResponse.json({ error: "Pending merge not found" }, { status: 404 })
  if (pending.status !== "pending") return NextResponse.json({ error: "Merge is not pending" }, { status: 409 })

  await mergeInventoryProductNames(pending.sourceNames, pending.targetName, { mergeCatalogProducts: true })
  const updated = await prisma.pendingProductMerge.update({
    where: { id },
    data: {
      status: "approved",
      approvedById: session.user.id ?? undefined,
      approvedAt: new Date(),
    },
  })
  return NextResponse.json(updated)
}
