import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"

const productKey = (name: string) => name.replace(/\s+/g, " ").trim().toLowerCase()

export async function GET() {
  const session = await auth()
  const role = session?.user?.role?.trim().toLowerCase()
  if (role !== "admin" && role !== "staff") {
    return NextResponse.json({ error: "Admin or staff access required" }, { status: 403 })
  }

  try {
    const products = await prisma.product.findMany({
      where: { price: { lte: 0 } },
      select: { name: true },
      orderBy: { name: "asc" },
    })
    const stocked = await prisma.inventoryStock.findMany({
      where: { inventory: { type: "stock" } },
      select: { productName: true },
    })
    const stockedNames = new Set(stocked.map((stock) => productKey(stock.productName)))
    return NextResponse.json(products
      .map((product) => product.name)
      .filter((name) => !stockedNames.has(productKey(name))))
  } catch (error) {
    console.error("Unable to load unstocked count products", error)
    return NextResponse.json({ error: "Unable to load unstocked products" }, { status: 500 })
  }
}
