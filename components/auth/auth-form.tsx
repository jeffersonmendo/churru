"use client";
import Link from "next/link";
import { useActionState } from "react";
import { signIn, sendRecovery, changePassword } from "@/app/auth/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from "@/components/ui/field";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { Separator } from "@/components/ui/separator";
export function AuthForm({
  mode,
  notice,
}: {
  mode: "login" | "forgot" | "reset";
  notice?: string;
}) {
  const action =
    mode === "login"
      ? signIn
      : mode === "forgot"
        ? sendRecovery
        : changePassword;
  const [state, formAction, pending] = useActionState(action, {});
  const title =
    mode === "login"
      ? "Good things start here."
      : mode === "forgot"
        ? "Let's get you back in."
        : "A fresh start.";
  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/30 p-6">
      <div className="flex w-full max-w-md flex-col gap-8">
        <Link
          href="/"
          className="text-center text-3xl font-semibold tracking-tight text-primary"
        >
          churru<span className="text-foreground">.</span>
        </Link>
        <Card>
          <CardHeader>
            <p className="text-sm text-muted-foreground">CHURRU WORKSPACE</p>
            <CardTitle>{title}</CardTitle>
            <CardDescription>
              {mode === "login"
                ? "Sign in to manage your daily operation."
                : mode === "forgot"
                  ? "We'll email you a secure password reset link."
                  : "Choose a new password for your account."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={formAction} className="flex flex-col gap-5">
              {notice && (
                <Alert>
                  <AlertDescription>
                    {notice === "password-updated"
                      ? "Password updated. Sign in with your new password."
                      : notice === "access-denied"
                        ? "This account does not have active staff access. Contact the owner."
                        : "The recovery link expired. Request a new one."}
                  </AlertDescription>
                </Alert>
              )}
              {state.error && (
                <Alert variant="destructive">
                  <AlertTitle>We couldn't complete that</AlertTitle>
                  <AlertDescription>{state.error}</AlertDescription>
                </Alert>
              )}
              {state.success && (
                <Alert>
                  <AlertTitle>Check your inbox</AlertTitle>
                  <AlertDescription>{state.success}</AlertDescription>
                </Alert>
              )}
              <FieldGroup>
                {mode !== "reset" && (
                  <Field>
                    <FieldLabel htmlFor="email">Email address</FieldLabel>
                    <Input
                      id="email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      required
                      disabled={pending}
                    />
                  </Field>
                )}
                {mode !== "forgot" && (
                  <Field>
                    <FieldLabel htmlFor="password">
                      {mode === "reset" ? "New password" : "Password"}
                    </FieldLabel>
                    <Input
                      id="password"
                      name="password"
                      type="password"
                      autoComplete={
                        mode === "reset" ? "new-password" : "current-password"
                      }
                      minLength={mode === "reset" ? 12 : undefined}
                      required
                      disabled={pending}
                    />
                    {mode === "reset" && (
                      <FieldDescription>
                        Use at least 12 characters.
                      </FieldDescription>
                    )}
                  </Field>
                )}
                {mode === "reset" && (
                  <Field>
                    <FieldLabel htmlFor="confirm">Confirm password</FieldLabel>
                    <Input
                      id="confirm"
                      name="confirm"
                      type="password"
                      autoComplete="new-password"
                      required
                      disabled={pending}
                    />
                  </Field>
                )}
                <Button type="submit" disabled={pending}>
                  {pending && <Spinner data-icon="inline-start" />}
                  {mode === "login"
                    ? "Sign in"
                    : mode === "forgot"
                      ? "Send recovery link"
                      : "Update password"}
                </Button>
              </FieldGroup>
            </form>
          </CardContent>
          <CardFooter className="flex flex-col gap-4">
            <Separator />
            <Link
              className="text-sm text-muted-foreground underline-offset-4 hover:underline"
              href={mode === "login" ? "/forgot-password" : "/login"}
            >
              {mode === "login" ? "Forgot your password?" : "Back to sign in"}
            </Link>
          </CardFooter>
        </Card>
        <p className="text-center text-sm text-muted-foreground">
          A private space for the Churru team. No public registration.
        </p>
      </div>
    </main>
  );
}
