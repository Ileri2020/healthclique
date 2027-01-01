import assert from "node:assert/strict"
import test from "node:test"
import {
  InventoryProductResolutionError,
  resolveInventoryProductId,
  type InventoryProductLookup,
} from "./inventory-product-resolution.ts"

const idA = "64a000000000000000000001"
const idB = "64a000000000000000000002"

const lookup = (overrides: Partial<InventoryProductLookup> = {}): InventoryProductLookup => ({
  getProductById: async (id) => ({ id }),
  getLinkedProductIds: async () => [],
  getExactProductIds: async () => [],
  ...overrides,
})

test("resolves legacy inventory names through their linked Product IDs", async () => {
  const productId = await resolveInventoryProductId(
    "Shop name",
    undefined,
    lookup({ getLinkedProductIds: async () => [idA, idA] }),
  )

  assert.equal(productId, idA)
})

test("falls back to an exact Product name for an unlinked legacy row", async () => {
  const productId = await resolveInventoryProductId(
    "Web product",
    undefined,
    lookup({ getExactProductIds: async () => [idA] }),
  )

  assert.equal(productId, idA)
})

test("leaves ambiguous legacy names unlinked and rejects mismatched explicit IDs", async () => {
  assert.equal(
    await resolveInventoryProductId(
      "Ambiguous",
      undefined,
      lookup({ getLinkedProductIds: async () => [idA, idB] }),
    ),
    undefined,
  )
  await assert.rejects(
    resolveInventoryProductId(
      "Shop name",
      idB,
      lookup({ getLinkedProductIds: async () => [idA] }),
    ),
    InventoryProductResolutionError,
  )
})

test("keeps the legacy sale row shape and adds Product IDs only when available", async () => {
  const { createInventorySaleRow } = await import("./inventory-sales-compat.ts")
  const legacy = createInventorySaleRow({
    productName: "Legacy product",
    customerName: "",
    salesPrice: 12,
    total: 24,
  }, "Legacy customer")
  const linked = createInventorySaleRow({ productName: "Shop product", salesPrice: 15 }, undefined, idA)

  assert.equal(legacy.productName, "Legacy product")
  assert.equal(legacy.customerName, "Legacy customer")
  assert.equal(legacy.price, 12)
  assert.equal("productId" in legacy, false)
  assert.equal(linked.productId, idA)
  assert.equal(linked.productName, "Shop product")
})

test("offline sale sync preserves old payloads and idempotent section keys", async () => {
  const { syncLocalSaleSections } = await import("./inventory-sales-compat.ts")
  const saved = new Map<string, { id: string }>()
  let createCount = 0
  const legacySections = [{ rows: [{ productName: "Legacy product", total: 20 }] }]
  const findExisting = async (key: string) => saved.get(key) ?? null
  const create = async (_section: typeof legacySections[number], _index: number, key: string) => {
    createCount += 1
    const result = { id: `sale-${createCount}` }
    saved.set(key, result)
    return result
  }

  const first = await syncLocalSaleSections("offline-sale-1", legacySections, findExisting, create)
  const retry = await syncLocalSaleSections("offline-sale-1", legacySections, findExisting, create)

  assert.deepEqual(first, [{ id: "sale-1", alreadySynced: false }])
  assert.deepEqual(retry, [{ id: "sale-1", alreadySynced: true }])
  assert.equal(createCount, 1)
})
