import { exportRestaurant, journalCsv, teamCsv } from "@/lib/backup";
import { audit } from "@/lib/audit";
import { isOwner, loadRestaurantContext } from "@/lib/permissions";
import { requireUser } from "@/lib/session";

/** Téléchargement de la copie du restaurant (propriétaire seulement). ?format=json | equipe | journal */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const ctx = await loadRestaurantContext(user.id, id);
  if (!ctx || !isOwner(ctx)) return new Response("Accès refusé.", { status: 403 });
  const format = new URL(req.url).searchParams.get("format") ?? "json";
  const data = await exportRestaurant(ctx);
  const day = new Date().toISOString().slice(0, 10);
  const slug = data.restaurant.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "restaurant";
  let body: string;
  let type: string;
  let file: string;
  if (format === "equipe") {
    [body, type, file] = [teamCsv(data), "text/csv; charset=utf-8", `equipe-${slug}-${day}.csv`];
  } else if (format === "journal") {
    [body, type, file] = [journalCsv(data), "text/csv; charset=utf-8", `journal-${slug}-${day}.csv`];
  } else {
    [body, type, file] = [JSON.stringify(data, null, 2), "application/json; charset=utf-8", `copie-${slug}-${day}.json`];
  }
  await audit(ctx, "backup.download", `a téléchargé une copie (${format === "json" ? "complète" : format})`);
  return new Response(body, {
    headers: { "Content-Type": type, "Content-Disposition": `attachment; filename="${file}"`, "Cache-Control": "no-store" },
  });
}
