import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const session = await auth()
  if (session?.user?.role?.trim().toLowerCase() !== "admin") {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 })
  }

  try {
    const inventory = await prisma.inventory.update({
      where: { id },
      data: {
        approvalStatus: "approved",
        approvedById: session.user.id ?? undefined,
        approvedAt: new Date(),
      },
    })
    return NextResponse.json(inventory)
  } catch (error) {
    console.error("Unable to approve Count stock", error)
    return NextResponse.json({ error: "Unable to approve stock" }, { status: 500 })
  }
}
