import { MapProviderError, searchOpenMapPlaces } from "@/lib/open-maps"
import { NextRequest, NextResponse } from "next/server"

export async function GET(request: NextRequest) {
  try {
    const query = request.nextUrl.searchParams.get("q") || ""
    if (query.trim().length < 3) return NextResponse.json({ suggestions: [] })
    return NextResponse.json({ suggestions: await searchOpenMapPlaces(query) })
  } catch (error) {
    if (error instanceof MapProviderError) return NextResponse.json({ error: error.message }, { status: error.status })
    return NextResponse.json({ error: "Address search is unavailable." }, { status: 500 })
  }
}
