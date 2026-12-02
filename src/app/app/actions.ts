"use server";

import { revalidatePath } from "next/cache";
import { createRestaurant } from "@/lib/restaurants";
import { requireUser } from "@/lib/session";
import { runAndRedirect, str } from "@/lib/actions";

export async function addRestaurant(form: FormData) {
  const user = await requireUser();
  await runAndRedirect("/app", "Restaurant ajouté.", async () => {
    await createRestaurant(user.id, str(form, "orgId"), str(form, "name"));
    revalidatePath("/app");
  });
}
