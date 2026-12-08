"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  submitTrackingFeedback,
  type FeedbackResult,
} from "@/app/track/actions";
import { record, type Row } from "@/lib/admin/format";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldError,
} from "@/components/ui/field";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const scores = [1, 2, 3, 4, 5] as const;
const faces = ["😞", "🙁", "😐", "🙂", "😍"];

export function TrackingFeedback({
  order,
  token,
  now,
}: {
  order: Row;
  token: string;
  now: number;
}) {
  const t = useTranslations("Tracking");
  const router = useRouter();
  const [answers, setAnswers] = useState({ experience: "", taste: "" });
  const [submitted, setSubmitted] = useState<Row | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<
    Extract<FeedbackResult, { ok: false }>["error"] | null
  >(null);
  const saved = submitted ?? record(order.feedback);
  const availableAt = Date.parse(String(order.feedback_available_at ?? ""));
  if (
    order.status !== "completed" ||
    !Number.isFinite(availableAt) ||
    now < availableAt
  )
    return null;
  const complete = saved.experience != null && saved.taste != null;
  const experience = String(saved.experience ?? answers.experience);
  const taste = String(saved.taste ?? answers.taste);

  async function submit() {
    if (pending || !experience || !taste) return;
    setPending(true);
    setError(null);
    try {
      const result = await submitTrackingFeedback({
        token,
        experience: Number(experience),
        taste: Number(taste),
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSubmitted(result.feedback);
      router.refresh();
    } catch {
      setError("feedbackError");
    } finally {
      setPending(false);
    }
  }

  return (
    <Card
      id="rating"
      role="region"
      aria-labelledby="rating-title"
      className="scroll-mt-6"
    >
      <CardHeader>
        <CardTitle>
          <h2 id="rating-title">
            {t(complete ? "feedbackThanks" : "feedbackTitle")}
          </h2>
        </CardTitle>
        <CardDescription>
          {t(complete ? "feedbackSaved" : "feedbackDescription")}
        </CardDescription>
      </CardHeader>
      {complete ? (
        <CardContent>
          <p role="status">
            {t("feedbackSummary", {
              experience: Number(saved.experience),
              taste: Number(saved.taste),
            })}
          </p>
        </CardContent>
      ) : (
        <form
          action={submit}
          className="flex flex-col gap-6"
          aria-busy={pending}
        >
          <CardContent>
            <FieldGroup>
              {(["experience", "taste"] as const).map((dimension) => {
                const value = dimension === "experience" ? experience : taste;
                const locked = saved[dimension] != null;
                return (
                  <Field key={dimension} data-disabled={pending || locked}>
                    <FieldLabel id={`rating-${dimension}`}>
                      {t(
                        dimension === "experience"
                          ? "feedbackExperience"
                          : "feedbackTaste",
                      )}
                    </FieldLabel>
                    <ToggleGroup
                      aria-labelledby={`rating-${dimension}`}
                      variant="outline"
                      size="lg"
                      className="grid w-full grid-cols-5 gap-1"
                      value={value ? [value] : []}
                      onValueChange={(values) =>
                        setAnswers((current) => ({
                          ...current,
                          [dimension]: values[0] ?? "",
                        }))
                      }
                      disabled={pending || locked}
                    >
                      {scores.map((score) => (
                        <ToggleGroupItem
                          key={score}
                          value={String(score)}
                          className="min-w-0 px-1"
                          aria-label={t("feedbackScore", {
                            score,
                            label: t(`feedbackScore${score}`),
                          })}
                        >
                          <span aria-hidden="true">{faces[score - 1]}</span>{" "}
                          {score}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  </Field>
                );
              })}
              {error && <FieldError>{t(error)}</FieldError>}
            </FieldGroup>
          </CardContent>
          <CardFooter>
            <Button type="submit" disabled={pending || !experience || !taste}>
              {t(pending ? "feedbackSaving" : "feedbackSubmit")}
            </Button>
          </CardFooter>
        </form>
      )}
    </Card>
  );
}
