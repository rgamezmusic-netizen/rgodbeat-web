import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";
import { isSiteAdmin } from "@/lib/auth/admin";
import { byId, listPeople, listReleases, loadBundles } from "@/lib/rights/data";
import { buildRecordingsCsv, buildWorksCsv, releaseEntries, slugForFile } from "@/lib/rights/model";
import { buildRegistrationSheet, buildSplitSheets } from "@/lib/rights/documents";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FORMATS = ["obras", "grabaciones", "hoja", "splits"] as const;

export async function GET(req: NextRequest, { params }: { params: Promise<{ releaseId: string }> }) {
  const user = await getCurrentUser();
  if (!user || !isSiteAdmin(user)) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const { releaseId } = await params;
  const format = req.nextUrl.searchParams.get("formato") as (typeof FORMATS)[number] | null;
  if (!UUID.test(releaseId) || !format || !FORMATS.includes(format)) {
    return NextResponse.json({ error: "Solicitud no válida" }, { status: 400 });
  }
  const release = byId(await listReleases()).get(releaseId);
  if (!release) return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  const [people, bundles] = await Promise.all([listPeople(), loadBundles({ releaseId })]);
  const pmap = byId(people);
  const entries = releaseEntries(releaseId, bundles);
  const base = slugForFile(release.title);
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

  if (format === "obras" || format === "grabaciones") {
    const csv = format === "obras" ? buildWorksCsv(release, entries, pmap) : buildRecordingsCsv(release, entries, pmap);
    return new NextResponse(csv, {
      headers: {
        ...headers,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${base}-${format}.csv"`,
      },
    });
  }
  const html =
    format === "hoja" ? buildRegistrationSheet(release, entries, pmap) : buildSplitSheets(release, entries, pmap);
  return new NextResponse(html, { headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
}
