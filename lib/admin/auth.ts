import "server-only";
import { connection } from "next/server";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createSupabaseServer } from "@/lib/supabase/server";
import { record, text } from "./format";
import { canAccess, homeFor, type Section, type StaffRole } from "./navigation";

export const requireStaff = cache(async () => {
  await connection();
  const client = await createSupabaseServer();
  const {
    data: { user },
    error,
  } = await client.auth.getUser();
  if (error || !user) redirect("/login");
  const result = await client.rpc("admin_get_session");
  if (result.error) {
    if (result.error.code === "42501") redirect("/login?notice=access-denied");
    throw new Error(
      "Cannot load staff permissions. Check Supabase and apply the latest migrations.",
    );
  }
  const role = text(record(result.data).role);
  if (!["owner", "admin", "kitchen", "pickup"].includes(role))
    redirect("/login?notice=access-denied");
  return {
    client,
    user: { id: user.id, email: user.email ?? "Staff" },
    role: role as StaffRole,
  };
});
export async function requireSection(section: Section) {
  const staff = await requireStaff();
  if (!canAccess(staff.role, section)) redirect(homeFor(staff.role));
  return staff;
}
