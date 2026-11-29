"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { createSupabaseServer } from "@/lib/supabase/server";
import { record, text } from "@/lib/admin/format";
import { homeFor, type StaffRole } from "@/lib/admin/navigation";
export type AuthState = {
  error?: string;
  success?: string;
  errors?: Record<string, string>;
};
export async function signIn(
  _state: AuthState,
  form: FormData,
): Promise<AuthState> {
  const parsed = z
    .object({ email: z.email(), password: z.string().min(1) })
    .safeParse({ email: form.get("email"), password: form.get("password") });
  if (!parsed.success)
    return {
      errors: Object.fromEntries(
        parsed.error.issues.map((issue) => [
          String(issue.path[0]),
          issue.path[0] === "email"
            ? "Enter a valid email address."
            : "Enter your password.",
        ]),
      ),
    };
  const client = await createSupabaseServer();
  const { error } = await client.auth.signInWithPassword(parsed.data);
  if (error)
    return {
      error: "Unable to sign in. Check your credentials and try again.",
    };
  const staff = await client.rpc("admin_get_session");
  if (staff.error) {
    await client.auth.signOut();
    redirect("/login?notice=access-denied");
  }
  redirect(homeFor(text(record(staff.data).role) as StaffRole));
}
export async function signOut() {
  const client = await createSupabaseServer();
  await client.auth.signOut();
  redirect("/login");
}
export async function sendRecovery(
  _state: AuthState,
  form: FormData,
): Promise<AuthState> {
  const email = z.email().safeParse(form.get("email"));
  if (!email.success)
    return { errors: { email: "Enter a valid email address." } };
  const origin = process.env.NEXT_PUBLIC_APP_URL;
  if (!origin)
    return { error: "Password recovery is not configured. Contact the owner." };
  const client = await createSupabaseServer();
  await client.auth.resetPasswordForEmail(email.data, {
    redirectTo: `${origin}/auth/callback?next=/reset-password`,
  });
  // Do not disclose whether a staff email exists.
  return {
    success:
      "If this account exists, a password reset link will arrive shortly.",
  };
}
export async function changePassword(
  _state: AuthState,
  form: FormData,
): Promise<AuthState> {
  const password = z.string().min(12).max(128).safeParse(form.get("password"));
  if (!password.success)
    return {
      errors: { password: "Use a password with 12 to 128 characters." },
    };
  if (password.data !== form.get("confirm"))
    return { errors: { confirm: "Enter the same password in both fields." } };
  const client = await createSupabaseServer();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user)
    return {
      error: "This recovery link is invalid or expired. Request a new one.",
    };
  const { error } = await client.auth.updateUser({ password: password.data });
  if (error)
    return {
      error: "Unable to update the password. Request a new recovery link.",
    };
  await client.auth.signOut();
  redirect("/login?notice=password-updated");
}
