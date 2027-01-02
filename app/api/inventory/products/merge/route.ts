import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { mergeInventoryProductNames } from "@/lib/merge-inventory-products"
import { prisma } from "@/lib/prisma"

export async function POST(req: Request) {
  try {
    const session = await auth()
    const role = session?.user?.role?.trim().toLowerCase()
    if (role !== "admin" && role !== "staff") return NextResponse.json({ error: "Admin or staff access required" }, { status: 403 })
    const body = await req.json()
    const { sourceProductName, sourceProductNames, targetProductName } = body

    const sources: string[] = Array.isArray(sourceProductNames)
      ? sourceProductNames.map((s: any) => String(s).trim()).filter(Boolean)
      : typeof sourceProductName === "string" && sourceProductName.trim()
        ? [sourceProductName.trim()]
        : []
    const target = typeof targetProductName === "string" ? targetProductName.trim() : ""

    if (!sources.length || !target) {
      return NextResponse.json({ error: "Source and target product names are required" }, { status: 400 })
    }

    const filteredSources = sources.filter((s) => s.toLowerCase() !== target.toLowerCase())
    if (!filteredSources.length) {
      return NextResponse.json({ error: "At least one source product must be different from target product" }, { status: 400 })
    }

    if (role === "staff") {
      const pending = await prisma.pendingProductMerge.create({
        data: {
          sourceNames: filteredSources,
          targetName: target,
          status: "pending",
          requestedById: session?.user?.id ?? undefined,
          requestedByName: session?.user?.name ?? undefined,
        },
      })
      return NextResponse.json({
        success: true,
        pendingApproval: true,
        pendingMergeId: pending.id,
        sourceProductNames: filteredSources,
        targetProductName: target,
      })
    }

    const result = await mergeInventoryProductNames(filteredSources, target, { mergeCatalogProducts: true })
    return NextResponse.json({
      success: true,
      sourceProductName: filteredSources[0],
      sourceProductNames: filteredSources,
      targetProductName: target,
      ...result,
    })
  } catch (error) {
    console.error(error)
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to merge products" }, { status: 500 })
  }
}
