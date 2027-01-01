export class InventoryProductResolutionError extends Error {}

export type InventoryProductLookup = {
  getProductById: (id: string) => Promise<{ id: string } | null>
  getLinkedProductIds: (productName: string) => Promise<string[]>
  getExactProductIds: (productName: string) => Promise<string[]>
}

const uniqueIds = (ids: string[]) => [...new Set(ids.filter(Boolean))]

export async function resolveInventoryProductId(
  productName: string,
  requestedProductId: string | undefined,
  lookup: InventoryProductLookup,
) {
  const name = productName.replace(/\s+/g, " ").trim()

  if (requestedProductId) {
    if (!/^[a-f\d]{24}$/i.test(requestedProductId))
      throw new InventoryProductResolutionError("Invalid product ID")
    const product = await lookup.getProductById(requestedProductId)
    if (!product) throw new InventoryProductResolutionError("Product ID does not exist")

    if (name) {
      const linkedIds = uniqueIds(await lookup.getLinkedProductIds(name))
      if (linkedIds.length && !linkedIds.includes(product.id))
        throw new InventoryProductResolutionError(`Product ID does not match inventory product "${name}"`)
    }
    return product.id
  }

  if (!name) return undefined

  const linkedIds = uniqueIds(await lookup.getLinkedProductIds(name))
  if (linkedIds.length === 1) return linkedIds[0]
  if (linkedIds.length > 1) return undefined

  const exactIds = uniqueIds(await lookup.getExactProductIds(name))
  return exactIds.length === 1 ? exactIds[0] : undefined
}
