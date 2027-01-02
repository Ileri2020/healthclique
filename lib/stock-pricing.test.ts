import assert from "node:assert/strict";
import test from "node:test";
import { getProductPrice, type ProductWithStock } from "./stock-pricing.ts";

const product = (overrides: Partial<ProductWithStock> = {}): ProductWithStock => ({
  id: "64a000000000000000000001",
  name: "Test product",
  price: 100,
  ...overrides,
});

test("uses the retail price from the latest stock without applying another markup", () => {
  assert.equal(
    getProductPrice(product({
      webPrice: 80,
      inventoryStocks: [{ pcsSalesPrice: 245 }],
    }), "customer"),
    245,
  );
});

test("applies the 1.3 margin to imported fixed-price products", () => {
  assert.equal(
    getProductPrice(product({ webPrice: 80 }), "customer"),
    130,
  );
});

test("uses the last recorded sale price for unstocked, non-imported products", () => {
  assert.equal(
    getProductPrice(product({
      inventorySales: [{ price: 220, total: 440, totalPcs: 2 }],
    }), "customer"),
    220,
  );
});

test("preserves role-based markup when no stock, import, or sale price exists", () => {
  assert.equal(getProductPrice(product(), "customer"), 135);
});
