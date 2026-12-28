import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"

export async function GET() {
  const session = await auth()
  const role = session?.user?.role?.trim().toLowerCase()
  if (role !== "admin" && role !== "staff") return NextResponse.json({ error: "Admin or staff access required" }, { status: 403 })
  const merges = await prisma.pendingProductMerge.findMany({
    orderBy: { createdAt: "desc" },
  })
  return NextResponse.json(merges)
}
