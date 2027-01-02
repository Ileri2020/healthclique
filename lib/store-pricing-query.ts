import type { Prisma } from "@prisma/client";

const approvedInventoryStatus = {
  OR: [
    { approvalStatus: "approved" },
    { approvalStatus: null },
    { approvalStatus: { isSet: false } },
  ],
};

export const storePricingInclude = {
  inventoryStocks: {
    where: {
      inventory: {
        type: "stock",
        ...approvedInventoryStatus,
      },
    },
    orderBy: { createdAt: "desc" },
    take: 1,
    select: {
      pcsSalesPrice: true,
      packSalesPrice: true,
      cartonSalesPrice: true,
      pcsCount: true,
      packsPerCarton: true,
    },
  },
  inventorySales: {
    where: {
      inventory: {
        type: "sale",
        ...approvedInventoryStatus,
      },
    },
    orderBy: [{ inventory: { date: "desc" } }, { createdAt: "desc" }],
    take: 1,
    select: {
      price: true,
      pcsSalesPrice: true,
      packSalesPrice: true,
      total: true,
      totalPcs: true,
      pcsQty: true,
      qty: true,
    },
  },
} satisfies Prisma.ProductInclude;
