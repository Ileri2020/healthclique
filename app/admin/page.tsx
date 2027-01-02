"use client";

import { motion } from "framer-motion";
import { useState, useMemo, useEffect } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { DataTableDemo } from "@/components/myComponents/subs/datatable";
import UserForm from "@/prisma/forms/UserForm";
import ProductForm from "@/prisma/forms/ProductForm";
import CategoryForm from "@/prisma/forms/CategoryForm";
import StockForm from "@/prisma/forms/StockForm";
import FeaturedProductForm from "@/prisma/forms/FeaturedProductForm";
import ReviewForm from "@/prisma/forms/ReviewForm";
import NotificationForm from "@/prisma/forms/NotificationForm";
import PaymentForm from "@/prisma/forms/PaymentForm";
import RefundForm from "@/prisma/forms/RefundForm";
import CartForm from "@/prisma/forms/CartForm";
import CouponForm from "@/prisma/forms/CouponForm";
import ShippingAddressForm from "@/prisma/forms/ShippingAddressForm";
import PostForm from "@/prisma/forms/PostForm";
import DeliveryFeeForm from "@/prisma/forms/DeliveryFeeForm";
import { Separator } from "@/components/ui/separator";
import { AccountUpgrade } from "@/components/myComponents/subs/AccountUpgrade";
import { AdminUserManager } from "@/components/myComponents/subs/AdminUserManager";

const forms = [
  { name: "User", component: UserForm },
  { name: "Product", component: ProductForm },
  { name: "Category", component: CategoryForm },
  { name: "Stock", component: StockForm },
  { name: "FeaturedProduct", component: FeaturedProductForm },
  { name: "Review", component: ReviewForm },
  { name: "Notification", component: NotificationForm },
  { name: "Payment", component: PaymentForm },
  { name: "Refund", component: RefundForm },
  { name: "Cart", component: CartForm },
  { name: "Coupon", component: CouponForm },
  { name: "DeliveryFee", component: DeliveryFeeForm },
  { name: "ShippingAddress", component: ShippingAddressForm },
  { name: "Post", component: PostForm },
];

import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";

const Admin = () => {
    const { data: session, status } = useSession();
    const router = useRouter();
    const isAdmin = session?.user?.role === "admin";

    useEffect(() => {
      if (status !== "loading") {
        if (!session || session.user?.role !== "admin") {
          router.push("/");
        }
      }
    }, [status, session, router]);

    const [selectedForms, setSelectedForms] = useState<string[]>([]);
    const [searchQuery, setSearchQuery] = useState("");

  const toggleForm = (name: string) => {
    setSelectedForms((prev) =>
      prev.includes(name) ? prev.filter((f) => f !== name) : [...prev, name]
    );
  };

  const filteredForms = useMemo(
    () =>
      forms.filter((f) =>
        f.name.toLowerCase().includes(searchQuery.toLowerCase())
      ),
    [searchQuery]
  );

  const toggleAll = () => {
    if (selectedForms.length === filteredForms.length) {
      setSelectedForms([]);
    } else {
      setSelectedForms(filteredForms.map((f) => f.name));
    }
  };

  const allSelected = selectedForms.length === filteredForms.length && filteredForms.length > 0;
  const partiallySelected = selectedForms.length > 0 && selectedForms.length < filteredForms.length;

  const columns = useMemo(
    () => [
      {
        accessorKey: "name",
        header: ({ table }: any) => (
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <Checkbox
                checked={allSelected}
                onCheckedChange={toggleAll}
                className={partiallySelected ? "bg-gray-400" : ""}
              />
              <span>Form Name</span>
            </div>
            <Input
              placeholder="Search forms..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="mt-1"
            />
          </div>
        ),
      },
      {
        accessorKey: "select",
        header: "Select",
        cell: ({ row }: any) => (
          <Checkbox
            checked={selectedForms.includes(row.original.name)}
            onCheckedChange={() => toggleForm(row.original.name)}
          />
        ),
      },
    ],
    [selectedForms, searchQuery, filteredForms, allSelected, toggleAll, partiallySelected, toggleForm]
  );

  if (status === "loading" || !isAdmin) {
    return null;
  }

  return (
    <motion.section
      initial={{ opacity: 0 }}
      animate={{
        opacity: 1,
        transition: { delay: 0.5, duration: 0.6, ease: "easeIn" },
      }}
      className="w-[100vw] p-4"
    >
      <div className="text-4xl font-semibold w-full text-center mb-6">
        Admin Dashboard
      </div>

      <div className="max-w-sm mx-auto mb-10 flex flex-col gap-3">
        <AdminUserManager />
        <AccountUpgrade />
      </div>

      {/* Render selected forms */}
      <div className="flex flex-col md:grid md:grid-cols-2 lg:grid-cols-3 gap-2 md:gap-5">
        {/* DataTable for form selection */}
        <div className="mb-6 max-w-md">
          <DataTableDemo columns={columns} data={filteredForms} />
        </div>

        {selectedForms.map((name) => {
          const FormComponent = forms.find((f) => f.name === name)?.component;
          return FormComponent ? <FormComponent key={name} /> : null;
        })}
      </div>

      <Separator className="my-10" />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-20">
        <div className="p-4 rounded-xl border bg-muted/20">
            <p className="text-xs font-black uppercase text-muted-foreground">Sales Revenue</p>
            <p className="text-2xl font-black mt-1">₦0.00</p>
        </div>
        <div className="p-4 rounded-xl border bg-muted/20">
            <p className="text-xs font-black uppercase text-muted-foreground">Estimated Profit</p>
            <p className="text-2xl font-black mt-1 text-emerald-600">₦0.00</p>
        </div>
        <div className="p-4 rounded-xl border bg-muted/20">
            <p className="text-xs font-black uppercase text-muted-foreground">Total Cost</p>
            <p className="text-2xl font-black mt-1 text-red-600">₦0.00</p>
        </div>
      </div>
    </motion.section>
  );
};

export default Admin;
