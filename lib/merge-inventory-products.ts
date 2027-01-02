import { prisma } from "@/lib/prisma"
import { getStockRetailPrice } from "@/lib/stock-pricing"

const normalizeProductName = (name: string) => name.replace(/\s+/g, " ").trim().toLowerCase()
const uniqueNames = (names: string[]) => [...new Set(names.filter(Boolean))]
const uniqueValues = <T>(values: T[]) => [...new Set(values)]

const isImportedProduct = (product: { webPrice: number | null; mergedFromWebProductId: string | null }) =>
  product.webPrice != null || product.mergedFromWebProductId != null

const approvedInventoryStatus = (status: string | null) => status == null || status === "approved"

type StockPriceRow = {
  productId: string | null
  productName: string
  pcsSalesPrice: number | null
  packSalesPrice: number | null
  cartonSalesPrice: number | null
  pcsCount: number | null
  packsPerCarton: number | null
  createdAt: Date
  inventory: { type: string; approvalStatus: string | null }
}

const stockRetailPriceForRow = (stock: StockPriceRow) => getStockRetailPrice({
  id: stock.productId ?? "",
  name: stock.productName,
  price: 0,
  inventoryStocks: [stock],
})

export async function mergeInventoryProductNames(
  source: string | string[],
  target: string,
  options: { mergeCatalogProducts?: boolean } = {}
) {
  const sourceList = (Array.isArray(source) ? source : [source])
    .map((name) => name.trim())
    .filter(Boolean)
  const targetName = target.trim()
  const targetKey = normalizeProductName(targetName)
  const distinctSources = [...new Set(sourceList)].filter((name) => normalizeProductName(name) !== targetKey)

  if (!distinctSources.length || !targetKey) {
    throw new Error("Valid source and target product names are required")
  }

  const names = uniqueNames([...distinctSources, targetName])
  const nameConditions = names.map((name) => ({
    productName: { equals: name, mode: "insensitive" as const },
  }))
  const productNameConditions = names.map((name) => ({
    name: { equals: name, mode: "insensitive" as const },
  }))

  return prisma.$transaction(async (tx) => {
    const [initialStocks, initialSales, countLines, shelfAssignments, productsByName] = await Promise.all([
      tx.inventoryStock.findMany({
        where: { OR: nameConditions },
        select: { id: true, productId: true },
      }),
      tx.inventorySale.findMany({
        where: { OR: nameConditions },
        select: { id: true, productId: true },
      }),
      tx.stockCountLine.findMany({
        where: { OR: nameConditions },
        select: { id: true, productName: true },
      }),
      tx.productShelf.findMany({
        where: { OR: nameConditions },
        select: { id: true, productName: true, shelfId: true, shelfName: true },
      }),
      options.mergeCatalogProducts
        ? tx.product.findMany({
            where: { OR: productNameConditions },
            include: { category: true },
          })
        : Promise.resolve([]),
    ])

    const linkedProductIds = options.mergeCatalogProducts
      ? uniqueValues([
          ...initialStocks.map((row) => row.productId).filter((id): id is string => Boolean(id)),
          ...initialSales.map((row) => row.productId).filter((id): id is string => Boolean(id)),
        ])
      : []
    const linkedProducts = linkedProductIds.length
      ? await tx.product.findMany({
          where: { id: { in: linkedProductIds } },
          include: { category: true },
        })
      : []
    const productsById = new Map<string, (typeof productsByName)[number]>(
      [...productsByName, ...linkedProducts].map((product) => [product.id, product])
    )
    const products = [...productsById.values()]
    const productIds = products.map((product) => product.id)
    const productReferenceConditions = productIds.length ? [{ productId: { in: productIds } }] : []
    const inventoryReferenceWhere = { OR: [...nameConditions, ...productReferenceConditions] }

    const [stocks, sales] = await Promise.all([
      tx.inventoryStock.findMany({
        where: inventoryReferenceWhere,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          productId: true,
          productName: true,
          pcsSalesPrice: true,
          packSalesPrice: true,
          cartonSalesPrice: true,
          pcsCount: true,
          packsPerCarton: true,
          createdAt: true,
          inventory: { select: { type: true, approvalStatus: true } },
        },
      }),
      tx.inventorySale.findMany({
        where: inventoryReferenceWhere,
        select: { id: true, productId: true, productName: true },
      }),
    ])

    const stockedProducts = products.filter((product) =>
      stocks.some((stock) =>
        stock.inventory.type === "stock"
        && approvedInventoryStatus(stock.inventory.approvalStatus)
        && (
          stock.productId === product.id
          || (!stock.productId && normalizeProductName(stock.productName) === normalizeProductName(product.name))
        )
      )
    )
    const targetProducts = products.filter((product) => normalizeProductName(product.name) === targetKey)
    const stockDateFor = (product: (typeof products)[number]) => stocks.find((stock) =>
      stock.inventory.type === "stock"
      && approvedInventoryStatus(stock.inventory.approvalStatus)
      && (
        stock.productId === product.id
        || (!stock.productId && normalizeProductName(stock.productName) === normalizeProductName(product.name))
      )
    )?.createdAt.getTime() ?? 0
    const winner = (
      targetProducts.find((product) => stockedProducts.some((stocked) => stocked.id === product.id))
      ?? [...stockedProducts].sort((a, b) => stockDateFor(b) - stockDateFor(a))[0]
      ?? targetProducts[0]
      ?? products[0]
    )

    let survivorId: string | undefined
    let mergedProductCount = 0
    let mergedCategoryCount = 0

    if (winner) {
      const importedProducts = products
        .filter(isImportedProduct)
        .sort((a, b) => {
          const aIsTarget = normalizeProductName(a.name) === targetKey ? 1 : 0
          const bIsTarget = normalizeProductName(b.name) === targetKey ? 1 : 0
          return bIsTarget - aIsTarget || b.createdAt.getTime() - a.createdAt.getTime()
        })
      const importedProduct = importedProducts[0]
      const contentPriority = uniqueValues([
        ...(importedProduct ? [importedProduct] : []),
        winner,
        ...products,
      ])
      const firstText = (values: Array<string | null | undefined>) =>
        values.find((value): value is string => Boolean(value?.trim())) ?? null
      const firstDefined = <T>(values: Array<T | null | undefined>) =>
        values.find((value): value is T => value !== null && value !== undefined)
      const stockForProduct = stocks.find((stock) =>
        stock.inventory.type === "stock"
        && approvedInventoryStatus(stock.inventory.approvalStatus)
        && (
          stock.productId === winner.id
          || (!stock.productId && normalizeProductName(stock.productName) === normalizeProductName(winner.name))
        )
        && stockRetailPriceForRow(stock)
      )
      const categoryIds = uniqueValues(products.map((product) => product.categoryId))
      const categories = await tx.category.findMany({ where: { id: { in: categoryIds } } })
      const categoryById = new Map<string, (typeof categories)[number]>(
        categories.map((category) => [category.id, category])
      )
      const preferredCategoryId = importedProduct?.categoryId ?? winner.categoryId
      const canonicalCategory = categoryById.get(preferredCategoryId)
      if (!canonicalCategory) throw new Error("A selected product category could not be found.")

      const mergedDescription = firstText(contentPriority.map((product) => product.description))
      const mergedCategoryDescription = firstText([
        canonicalCategory.description,
        ...categories.filter((category) => category.id !== canonicalCategory.id).map((category) => category.description),
      ])
      const mergedCategoryImage = firstText([
        canonicalCategory.image,
        ...categories.filter((category) => category.id !== canonicalCategory.id).map((category) => category.image),
      ])
      const duplicateCategoryIds = categoryIds.filter((id) => id !== canonicalCategory.id)
      if (duplicateCategoryIds.length) {
        await tx.product.updateMany({
          where: { categoryId: { in: duplicateCategoryIds } },
          data: { categoryId: canonicalCategory.id },
        })
        await tx.category.deleteMany({ where: { id: { in: duplicateCategoryIds } } })
        mergedCategoryCount = duplicateCategoryIds.length
      }
      if (
        canonicalCategory.description !== mergedCategoryDescription
        || canonicalCategory.image !== mergedCategoryImage
      ) {
        await tx.category.update({
          where: { id: canonicalCategory.id },
          data: { description: mergedCategoryDescription, image: mergedCategoryImage },
        })
      }

      const candidateIds = products.map((product) => product.id)
      const sourceProductIds = candidateIds.filter((id) => id !== winner.id)
      const activeIngredients = sourceProductIds.length
        ? await tx.activeIngredient.findMany({ where: { productIds: { hasSome: candidateIds } } })
        : []
      const healthConcerns = sourceProductIds.length
        ? await tx.healthConcern.findMany({ where: { productIds: { hasSome: candidateIds } } })
        : []
      const mergeRelationIds = (ids: string[]) =>
        uniqueValues([...ids.filter((id) => !candidateIds.includes(id)), winner.id])
      for (const ingredient of activeIngredients) {
        await tx.activeIngredient.update({
          where: { id: ingredient.id },
          data: { productIds: mergeRelationIds(ingredient.productIds) },
        })
      }
      for (const concern of healthConcerns) {
        await tx.healthConcern.update({
          where: { id: concern.id },
          data: { productIds: mergeRelationIds(concern.productIds) },
        })
      }

      const images = uniqueValues(contentPriority.flatMap((product) => product.images).filter(Boolean))
      const activeIngredientIds = uniqueValues(products.flatMap((product) => product.activeIngredientIds))
      const healthConcernIds = uniqueValues(products.flatMap((product) => product.healthConcernIds))
      const patientGroups = uniqueValues(products.flatMap((product) => product.for))
      const price = stockForProduct
        ? stockRetailPriceForRow(stockForProduct) ?? winner.price
        : winner.price
      const importedWebPrice = importedProduct?.webPrice ?? importedProduct?.price
      const mergedFromWebProductId = importedProduct
        ? importedProduct.mergedFromWebProductId ?? (importedProduct.webPrice != null ? importedProduct.id : null)
        : winner.mergedFromWebProductId

      await tx.product.update({
        where: { id: winner.id },
        data: {
          name: targetName,
          price,
          description: mergedDescription,
          categoryId: canonicalCategory.id,
          images,
          activeIngredientIds,
          healthConcernIds,
          for: patientGroups,
          webName: firstText([importedProduct?.webName, importedProduct?.name, winner.webName]),
          webPrice: importedWebPrice ?? winner.webPrice,
          mergedFromWebProductId,
          brandId: firstDefined(contentPriority.map((product) => product.brandId)) ?? null,
          scarce: firstDefined(contentPriority.map((product) => product.scarce)) ?? null,
          regulatoryClassification: firstText(contentPriority.map((product) => product.regulatoryClassification)) ?? "OTC",
          requiresPrescription: firstDefined(contentPriority.map((product) => product.requiresPrescription)) ?? false,
          weight: firstText(contentPriority.map((product) => product.weight)),
          numberPcs: firstText(contentPriority.map((product) => product.numberPcs)),
          form: firstText(contentPriority.map((product) => product.form)),
        },
      })

      if (sourceProductIds.length) {
        await tx.stock.updateMany({ where: { productId: { in: sourceProductIds } }, data: { productId: winner.id } })
        await tx.review.updateMany({ where: { productId: { in: sourceProductIds } }, data: { productId: winner.id } })
        await tx.priceFeedback.updateMany({ where: { productId: { in: sourceProductIds } }, data: { productId: winner.id } })
        await tx.cartItem.updateMany({ where: { productId: { in: sourceProductIds } }, data: { productId: winner.id } })
        await tx.bulkPrice.updateMany({ where: { productId: { in: sourceProductIds } }, data: { productId: winner.id } })
        await tx.heavilyDiscountedProduct.updateMany({
          where: { productId: { in: sourceProductIds } },
          data: { productId: winner.id },
        })

        const [featuredRows, vendorRows, sourceWishlists, targetWishlists] = await Promise.all([
          tx.featuredProduct.findMany({ where: { productId: { in: candidateIds } } }),
          tx.productVendor.findMany({ where: { productId: { in: candidateIds } } }),
          tx.wishlist.findMany({ where: { productId: { in: sourceProductIds } } }),
          tx.wishlist.findMany({ where: { productId: winner.id }, select: { userId: true } }),
        ])

        const survivorFeatured = featuredRows.find((row) => row.productId === winner.id)
        const sourceFeatured = featuredRows.filter((row) => row.productId !== winner.id)
        if (survivorFeatured) {
          await tx.featuredProduct.deleteMany({ where: { id: { in: sourceFeatured.map((row) => row.id) } } })
        } else if (sourceFeatured.length) {
          const [featuredToKeep, ...featuredToDelete] = sourceFeatured
          await tx.featuredProduct.update({
            where: { id: featuredToKeep.id },
            data: { productId: winner.id },
          })
          await tx.featuredProduct.deleteMany({ where: { id: { in: featuredToDelete.map((row) => row.id) } } })
        }

        const targetVendorIds = new Set(
          vendorRows.filter((row) => row.productId === winner.id).map((row) => row.vendorId)
        )
        let targetHasDefaultVendor = vendorRows.some((row) => row.productId === winner.id && row.isDefault)
        for (const vendorRow of vendorRows.filter((row) => row.productId !== winner.id)) {
          if (targetVendorIds.has(vendorRow.vendorId)) {
            const targetVendor = vendorRows.find((row) =>
              row.productId === winner.id && row.vendorId === vendorRow.vendorId
            )
            if (vendorRow.isDefault && !targetHasDefaultVendor && targetVendor) {
              await tx.productVendor.update({
                where: { id: targetVendor.id },
                data: { isDefault: true },
              })
              targetHasDefaultVendor = true
            }
            await tx.productVendor.delete({ where: { id: vendorRow.id } })
            continue
          }
          await tx.productVendor.update({
            where: { id: vendorRow.id },
            data: {
              productId: winner.id,
              ...(vendorRow.isDefault && targetHasDefaultVendor ? { isDefault: false } : {}),
            },
          })
          targetVendorIds.add(vendorRow.vendorId)
          if (vendorRow.isDefault) targetHasDefaultVendor = true
        }

        const targetWishlistUsers = new Set(targetWishlists.map((row) => row.userId))
        const duplicateWishlistIds = sourceWishlists
          .filter((row) => targetWishlistUsers.has(row.userId))
          .map((row) => row.id)
        const wishlistIdsToMove = sourceWishlists
          .filter((row) => !targetWishlistUsers.has(row.userId))
          .map((row) => row.id)
        if (duplicateWishlistIds.length) {
          await tx.wishlist.deleteMany({ where: { id: { in: duplicateWishlistIds } } })
        }
        if (wishlistIdsToMove.length) {
          await tx.wishlist.updateMany({
            where: { id: { in: wishlistIdsToMove } },
            data: { productId: winner.id },
          })
        }

        await tx.product.deleteMany({ where: { id: { in: sourceProductIds } } })
        mergedProductCount = sourceProductIds.length
      }
      survivorId = winner.id
    }

    const stockResult = stocks.length
      ? await tx.inventoryStock.updateMany({
          where: { id: { in: stocks.map((row) => row.id) } },
          data: { productName: targetName, ...(survivorId ? { productId: survivorId } : {}) },
        })
      : { count: 0 }
    const saleResult = sales.length
      ? await tx.inventorySale.updateMany({
          where: { id: { in: sales.map((row) => row.id) } },
          data: { productName: targetName, ...(survivorId ? { productId: survivorId } : {}) },
        })
      : { count: 0 }
    const countResult = countLines.length
      ? await tx.stockCountLine.updateMany({
          where: { id: { in: countLines.map((row) => row.id) } },
          data: { productName: targetName },
        })
      : { count: 0 }

    const sourceAssignments = shelfAssignments.filter((row) =>
      normalizeProductName(row.productName) !== targetKey
    )
    const targetAssignments = shelfAssignments.filter((row) =>
      normalizeProductName(row.productName) === targetKey
    )
    const shelfSurvivor = targetAssignments[0] ?? sourceAssignments[0]
    if (shelfSurvivor) {
      const shelfId = targetAssignments.find((row) => row.shelfId)?.shelfId
        ?? sourceAssignments.find((row) => row.shelfId)?.shelfId
        ?? null
      const shelfName = targetAssignments.find((row) => row.shelfName)?.shelfName
        ?? sourceAssignments.find((row) => row.shelfName)?.shelfName
        ?? null
      await tx.productShelf.update({
        where: { id: shelfSurvivor.id },
        data: { productName: targetName, shelfId, shelfName },
      })
      const duplicateShelfIds = [...targetAssignments, ...sourceAssignments]
        .filter((row) => row.id !== shelfSurvivor.id)
        .map((row) => row.id)
      if (duplicateShelfIds.length) {
        await tx.productShelf.deleteMany({ where: { id: { in: duplicateShelfIds } } })
      }
    }

    return {
      updatedStocksCount: stockResult.count,
      updatedSalesCount: saleResult.count,
      updatedCountLinesCount: countResult.count,
      updatedShelfCount: sourceAssignments.length,
      mergedProductCount,
      mergedCategoryCount,
    }
  })
}
