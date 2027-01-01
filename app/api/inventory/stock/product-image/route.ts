import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { prisma } from "@/lib/prisma"
import { handleUpload } from "@/app/api/file/cloudinary"
import { resolveInventoryProductId } from "@/lib/inventory-products"
import { InventoryProductResolutionError } from "@/lib/inventory-product-resolution"

export async function POST(request: Request) {
  const session = await auth()
  if (session?.user?.role?.trim().toLowerCase() !== "admin" && session?.user?.role?.trim().toLowerCase() !== "staff") {
    return NextResponse.json({ error: "Admin or staff access required" }, { status: 403 })
  }

  try {
    const body = await request.json()
    const productName = String(body.productName || "").trim()
    const file = typeof body.file === "string" ? body.file : ""
    if (!productName) return NextResponse.json({ error: "Product name required" }, { status: 400 })

    const productId = await resolveInventoryProductId(productName, body.productId)
    let product = productId
      ? await prisma.product.findUnique({ where: { id: productId } })
      : await prisma.product.findFirst({ where: { name: { equals: productName, mode: "insensitive" } } })
    if (!product) {
      const category = await prisma.category.upsert({
        where: { name: "Uncategorized" },
        update: {},
        create: { name: "Uncategorized" },
      })
      product = await prisma.product.create({
        data: {
          name: productName,
          categoryId: category.id,
          price: 0,
          activeIngredientIds: [],
          healthConcernIds: [],
        },
      })
    }
    if (body.createOnly === true) return NextResponse.json({ id: product.id })
    if (!file) return NextResponse.json({ error: "Image required" }, { status: 400 })
    const uploaded = await handleUpload(file)
    await prisma.product.update({
      where: { id: product.id },
      data: { images: { push: uploaded.secure_url } },
    })
    return NextResponse.json({ id: product.id, url: uploaded.secure_url })
  } catch (error) {
    if (error instanceof InventoryProductResolutionError)
      return NextResponse.json({ error: error.message }, { status: 400 })
    console.error("Unable to save Count product image", error)
    return NextResponse.json({ error: "Unable to save product image" }, { status: 500 })
  }
}
