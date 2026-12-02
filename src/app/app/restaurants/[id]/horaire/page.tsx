import { WeekGrid } from "@/components/WeekGrid";
import { one, type SearchParams } from "@/components/Flash";
import { requireSchedulerPage } from "@/lib/page-context";
import { getManagerWeek } from "@/lib/schedule";
import { isDateStr, todayIn } from "@/lib/time";

export default async function HorairePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SearchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const { ctx, restaurant } = await requireSchedulerPage(id);
  const asked = one(sp.semaine);
  const date = asked && isDateStr(asked) ? asked : todayIn(restaurant.timezone);
  const week = await getManagerWeek(ctx, date);
  return <WeekGrid week={week} />;
}
