"use client";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
import { signIn, sendRecovery, changePassword } from "@/app/auth/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
  FieldError,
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
import { toast } from "@/components/ui/toast";
import { Spinner } from "@/components/ui/spinner";
import { Separator } from "@/components/ui/separator";
import { ModeToggle } from "@/components/mode-toggle";
export function AuthForm({
  mode,
  notice,
}: {
  mode: "login" | "forgot" | "reset";
  notice?: string;
}) {
  const t = useTranslations("App");
  const action =
    mode === "login"
      ? signIn
      : mode === "forgot"
        ? sendRecovery
        : changePassword;
  const [state, formAction, pending] = useActionState(action, {});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!pending && state.errors)
      form.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
  }, [state, pending]);
  useEffect(() => {
    if (state.error)
      toast.add({
        type: "error",
        title: t("unableToCompleteTheRequest"),
        description: state.error,
      });
  }, [state]);
  const title =
    mode === "login"
      ? t("signIn")
      : mode === "forgot"
        ? t("passwordRecovery")
        : t("newPassword");
  return (
    <main className="flex min-h-dvh items-center justify-center bg-muted/30 p-6">
      <div className="flex w-full max-w-md flex-col gap-8">
        <div className="flex justify-end">
          <ModeToggle />
        </div>
        <Link
          href="/"
          className="text-center text-3xl font-semibold tracking-tight text-primary"
        >
          {t("churru3")}
          <span className="text-foreground">.</span>
        </Link>
        <Card>
          <CardHeader>
            <p className="text-sm text-muted-foreground">
              {t("churruWorkspace")}
            </p>
            <CardTitle>{title}</CardTitle>
            <CardDescription>
              {mode === "login"
                ? t("signInToManageYourDailyOperation")
                : mode === "forgot"
                  ? t("weLlEmailYouASecurePasswordResetLink")
                  : t("chooseANewPasswordForYourAccount")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              ref={form}
              noValidate
              action={formAction}
              className="flex flex-col gap-5"
            >
              {notice && (
                <Alert>
                  <AlertDescription>
                    {notice === "password-updated"
                      ? t("passwordUpdatedSignInWithYourNewPassword")
                      : notice === "access-denied"
                        ? t("thisAccountDoesNotHaveActiveStaffAccessContact")
                        : t("theRecoveryLinkExpiredRequestANewOne")}
                  </AlertDescription>
                </Alert>
              )}
              {state.success && (
                <Alert>
                  <AlertTitle>{t("checkYourInbox")}</AlertTitle>
                  <AlertDescription>{state.success}</AlertDescription>
                </Alert>
              )}
              <FieldGroup>
                {mode !== "reset" && (
                  <Field data-invalid={!!state.errors?.email}>
                    <FieldLabel htmlFor="email">{t("emailAddress")}</FieldLabel>
                    <Input
                      id="email"
                      name="email"
                      aria-invalid={!!state.errors?.email}
                      aria-describedby={`email-help${state.errors?.email ? " email-error" : ""}`}
                      type="email"
                      autoComplete="email"
                      placeholder={t("youExampleCom")}
                      required
                      disabled={pending}
                    />
                    <FieldDescription id="email-help">
                      {t(
                        "useTheEmailAddressAssociatedWithYourStaffAccount",
                      )}{" "}
                    </FieldDescription>
                    {state.errors?.email && (
                      <FieldError id="email-error">
                        {state.errors.email}
                      </FieldError>
                    )}
                  </Field>
                )}
                {mode !== "forgot" && (
                  <Field data-invalid={!!state.errors?.password}>
                    <FieldLabel htmlFor="password">
                      {mode === "reset" ? t("newPassword") : t("password")}
                    </FieldLabel>
                    <Input
                      id="password"
                      name="password"
                      aria-invalid={!!state.errors?.password}
                      aria-describedby={`password-help${state.errors?.password ? " password-error" : ""}`}
                      type="password"
                      autoComplete={
                        mode === "reset" ? "new-password" : "current-password"
                      }
                      placeholder={
                        mode === "reset"
                          ? t("atLeast12Characters")
                          : t("enterYourPassword2")
                      }
                      minLength={mode === "reset" ? 12 : undefined}
                      required
                      disabled={pending}
                    />
                    <FieldDescription id="password-help">
                      {mode === "reset"
                        ? t("useANewPasswordWith12To128Characters")
                        : t("enterYourCurrentStaffAccountPassword")}
                    </FieldDescription>
                    {state.errors?.password && (
                      <FieldError id="password-error">
                        {state.errors.password}
                      </FieldError>
                    )}
                  </Field>
                )}
                {mode === "reset" && (
                  <Field data-invalid={!!state.errors?.confirm}>
                    <FieldLabel htmlFor="confirm">
                      {t("confirmPassword")}
                    </FieldLabel>
                    <Input
                      id="confirm"
                      name="confirm"
                      placeholder={t("repeatYourNewPassword")}
                      aria-invalid={!!state.errors?.confirm}
                      aria-describedby={`confirm-help${state.errors?.confirm ? " confirm-error" : ""}`}
                      type="password"
                      autoComplete="new-password"
                      required
                      disabled={pending}
                    />
                    <FieldDescription id="confirm-help">
                      {t("reEnterTheNewPasswordExactlyAsWrittenAbove")}{" "}
                    </FieldDescription>
                    {state.errors?.confirm && (
                      <FieldError id="confirm-error">
                        {state.errors.confirm}
                      </FieldError>
                    )}
                  </Field>
                )}
                <Button type="submit" disabled={pending}>
                  {pending && <Spinner data-icon="inline-start" />}
                  {mode === "login"
                    ? t("signIn")
                    : mode === "forgot"
                      ? t("sendRecoveryLink")
                      : t("updatePassword")}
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
              {mode === "login" ? t("forgotYourPassword") : t("backToSignIn")}
            </Link>
          </CardFooter>
        </Card>
        <p className="text-center text-sm text-muted-foreground">
          {t("aPrivateSpaceForTheChurruTeamNoPublic")}{" "}
        </p>
      </div>
    </main>
  );
}
