type SaleRowInput = Record<string, unknown>

const optionalNumber = (value: unknown) =>
  value === "" || value == null ? undefined : Number(value)

const optionalString = (value: unknown) =>
  value == null || value === "" ? undefined : String(value).trim() || undefined

export function createInventorySaleRow(
  value: unknown,
  customerName?: string,
  productId?: string,
) {
  const row = value && typeof value === "object" ? value as SaleRowInput : {}
  const rowCustomerName = String(row.customerName || customerName || "") || undefined

  return {
    sn: optionalNumber(row.sn),
    customerSn: optionalNumber(row.customerSn),
    customerName: rowCustomerName,
    productName: String(row.productName || ""),
    ...(productId ? { productId } : {}),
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
  }
}

export const localSaleSyncId = (localSaleId: string, sectionIndex: number) =>
  `${localSaleId}:${sectionIndex}`

export type LocalSaleSyncResult = { id: string; alreadySynced: boolean }

export async function syncLocalSaleSections<T>(
  localSaleId: string,
  sections: readonly T[],
  findExisting: (localSyncId: string) => Promise<{ id: string } | null>,
  create: (section: T, sectionIndex: number, localSyncId: string) => Promise<{ id: string }>,
): Promise<LocalSaleSyncResult[]> {
  const results: LocalSaleSyncResult[] = []
  for (const [sectionIndex, section] of sections.entries()) {
    const localSyncId = localSaleSyncId(localSaleId, sectionIndex)
    const existing = await findExisting(localSyncId)
    if (existing) {
      results.push({ id: existing.id, alreadySynced: true })
      continue
    }
    const created = await create(section, sectionIndex, localSyncId)
    results.push({ id: created.id, alreadySynced: false })
  }
  return results
}
