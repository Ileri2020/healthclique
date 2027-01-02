"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { format, subDays } from "date-fns";
import { Calendar as CalendarIcon, Download } from "lucide-react";
import type { DateRange } from "react-day-picker";
import { KpiSection } from "@/components/analytics/KpiSection";
import { ChartCard } from "@/components/analytics/cards/ChartCard";
import { BrowserVisitCard } from "@/components/analytics/cards/BrowserVisitCard";
import { RevenueChart } from "@/components/analytics/charts/RevenueChart";
import { CartStatusChart } from "@/components/analytics/charts/CartStatusChart";
import { TopProductsChart } from "@/components/analytics/charts/TopProductsChart";
import { ProfitChart } from "@/components/analytics/charts/ProfitChart";
import { VisitAnalysisChart } from "@/components/analytics/charts/VisitAnalysisChart";
import { RefundReasonChart } from "@/components/analytics/charts/RefundReasonChart";
import { UserRoleChart } from "@/components/analytics/charts/UserRoleChart";
import { PostCategoryChart } from "@/components/analytics/charts/PostCategoryChart";
import { Button } from "@/components/ui/button";
import { KpiSectionSkeleton, ChartSkeleton } from "@/components/skeletons";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";

export default function AdminAnalyticsDashboard() {
  const { data: session, status } = useSession();
  const [date, setDate] = useState<DateRange | undefined>({
    from: subDays(new Date(), 30),
    to: new Date(),
  });
  const [data, setData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);
  const from = date?.from?.toISOString();
  const to = date?.to?.toISOString();

  useEffect(() => {
    if (!from || !to) return;
    const controller = new AbortController();
    setIsLoading(true);
    fetch(`/api/analytics?from=${from}&to=${to}`, { signal: controller.signal })
      .then((response) => response.json())
      .then((json) => setData(json))
      .catch((error) => {
        if (!controller.signal.aborted) console.error("Failed to fetch analytics:", error);
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false);
      });
    return () => controller.abort();
  }, [from, to]);

  if (status === "loading" || session?.user?.role !== "admin") return null;

  return (
    <div className="flex-1 space-y-6 p-4 md:p-8 pt-6">
      <div className="flex flex-col space-y-2 md:flex-row md:items-center md:justify-between space-x-2">
        <h2 className="text-3xl font-bold tracking-tight">Analytics Dashboard</h2>
        <div className="flex items-center space-x-2">
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="justify-start text-left font-normal w-[240px]">
                <CalendarIcon className="mr-2 h-4 w-4" />
                {date?.from ? date.to ? `${format(date.from, "LLL dd, y")} - ${format(date.to, "LLL dd, y")}` : format(date.from, "LLL dd, y") : "Pick a date range"}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="end">
              <Calendar initialFocus mode="range" defaultMonth={date?.from} selected={date} onSelect={setDate} numberOfMonths={2} />
            </PopoverContent>
          </Popover>
          <Button><Download className="mr-2 h-4 w-4" />Export</Button>
        </div>
      </div>
      {isLoading ? (
        <>
          <KpiSectionSkeleton count={4} />
          <ChartSkeleton />
          <ChartSkeleton />
          <ChartSkeleton />
        </>
      ) : data ? (
        <>
          <KpiSection data={data?.kpis} isLoading={isLoading} />
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-7">
            <ChartCard title="Revenue Over Time" className="col-span-4"><RevenueChart data={data?.revenueOverTime} isLoading={isLoading} /></ChartCard>
            <ChartCard title="Cart Status Distribution" className="col-span-3"><CartStatusChart data={data?.cartStatusCounts} isLoading={isLoading} /></ChartCard>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-7">
            <ChartCard title="Profit & Revenue Analysis" className="col-span-4"><ProfitChart data={data?.profitOverTime} isLoading={isLoading} /></ChartCard>
            <ChartCard title="Top Selling Products" className="col-span-3"><TopProductsChart data={data?.topProducts} isLoading={isLoading} /></ChartCard>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-7">
            <ChartCard title="Daily Site Visits" className="col-span-4"><VisitAnalysisChart data={data?.dailyVisits} isLoading={isLoading} /></ChartCard>
            <ChartCard title="Refund Reasons" className="col-span-3"><RefundReasonChart data={data?.refunds} isLoading={isLoading} /></ChartCard>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-7">
            <ChartCard title="Posts by Category" className="col-span-4"><PostCategoryChart data={data?.postsByCategory} isLoading={isLoading} /></ChartCard>
            <ChartCard title="User Roles Distribution" className="col-span-3"><UserRoleChart data={data?.userRoles} isLoading={isLoading} /></ChartCard>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
            <ChartCard title="New Users (Period)" className="col-span-2"><Metric value={data?.kpis?.newUsers} total={data?.kpis?.totalUsers} label="New Users" /></ChartCard>
            <ChartCard title="New Products (Period)" className="col-span-2"><Metric value={data?.kpis?.newProducts} total={data?.kpis?.totalProducts} label="New Products" /></ChartCard>
            <BrowserVisitCard uniqueBrowsers={data?.kpis?.totalUniqueBrowsers ?? 0} isLoading={isLoading} />
            <ChartCard title="Brands" className="col-span-2"><Metric value={data?.kpis?.totalBrands} label="Brands" /></ChartCard>
            <ChartCard title="Posts (Period)" className="col-span-2"><Metric value={data?.kpis?.newPosts} total={data?.kpis?.totalPosts} label="New Posts" /></ChartCard>
            <ChartCard title="Total Visits (Period)" className="col-span-2"><Metric value={data?.kpis?.totalVisits} label="Site Visits" /></ChartCard>
          </div>
        </>
      ) : (
        <div className="text-center py-12"><p className="text-muted-foreground">No data available</p></div>
      )}
    </div>
  );
}

function Metric({ value, total, label }: { value?: number; total?: number; label: string }) {
  return (
    <div className="flex flex-col items-center justify-center h-48">
      <span className="text-4xl font-bold text-primary">{value ?? 0}</span>
      <span className="text-muted-foreground mt-2">{label}</span>
      {total !== undefined && <span className="text-xs text-muted-foreground">Total: {total}</span>}
    </div>
  );
}
