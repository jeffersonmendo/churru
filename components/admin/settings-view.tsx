"use client";

import { useAdminFormat } from "@/i18n/use-admin-format";
import { useTranslations } from "next-intl";
import { type AdminData } from "@/lib/admin/data";
import { record, rows, text, dollars, type Row } from "@/lib/admin/format";
import { LanguageSwitcher } from "@/components/i18n/language-switcher";
import { PageHeading, Panel, TablePanel } from "./shared";
import { OperationDialog } from "./operation-dialog";
import { DataTable } from "./data-table";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  ItemGroup,
  Item,
  ItemContent,
  ItemTitle,
  ItemDescription,
} from "@/components/ui/item";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
export function SettingsView({ data }: { data: AdminData }) {
  const { label } = useAdminFormat();
  const t = useTranslations("App");
  const c = data.configuration;
  const s = record(c.business);
  const publicContent = record(s.public_content);
  const summary = (keys: string[]) => (
    <ItemGroup>
      {keys.map((key) => (
        <Item key={key}>
          <ItemContent>
            <ItemTitle>{label(key)}</ItemTitle>
            <ItemDescription>
              {typeof s[key] === "boolean"
                ? s[key]
                  ? t("yes")
                  : t("no")
                : [
                      "operating_mode",
                      "tracking_starts_at",
                      "queue_policy",
                    ].includes(key)
                  ? label(s[key])
                  : text(s[key], t("notConfigured"))}
            </ItemDescription>
          </ItemContent>
        </Item>
      ))}
    </ItemGroup>
  );
  return (
    <>
      <PageHeading
        title={t("sectionSettingsTitle")}
        description={t("sectionSettingsDescription")}
      />
      <Tabs defaultValue="business">
        <TabsList variant="line" className="h-auto flex-wrap">
          <TabsTrigger value="business">{t("business")}</TabsTrigger>
          <TabsTrigger value="hours">{t("hours")}</TabsTrigger>
          <TabsTrigger value="payments">{t("payments")}</TabsTrigger>
          <TabsTrigger value="kitchen">{t("kitchen")}</TabsTrigger>
          <TabsTrigger value="policies">{t("policies")}</TabsTrigger>
          <TabsTrigger value="brand">{t("webBrand")}</TabsTrigger>
          <TabsTrigger value="messages">{t("messages")}</TabsTrigger>
          <TabsTrigger value="language">{t("language")}</TabsTrigger>
        </TabsList>
        <TabsContent value="language">
          <Panel title={t("language")} description={t("languageDescription")}>
            <LanguageSwitcher />
          </Panel>
        </TabsContent>
        <TabsContent value="business">
          <Panel
            title={t("businessOperation")}
            description={t("closingOrPausingNewOrdersDoesNotCancelExisting")}
            actions={
              <OperationDialog
                operation="business"
                initial={{
                  ...s,
                  tax_rate_bps:
                    s.tax_rate_bps === null ? "" : dollars(s.tax_rate_bps),
                }}
                label={t("editOperation")}
              />
            }
          >
            {summary([
              "name",
              "operating_mode",
              "launch_ready",
              "tax_inclusive",
              "pickup_instructions",
            ])}
            <p className="px-4 text-sm text-muted-foreground">
              {t("confirmedTaxRate")}{" "}
              {s.tax_rate_bps === null
                ? t("notConfigured")
                : `${dollars(s.tax_rate_bps)}%`}
            </p>
          </Panel>
        </TabsContent>
        <TabsContent value="hours">
          <TablePanel
            title={t("californiaOperatingHours")}
            description={t(
              "dateExceptionsTakePriorityOverTheRecurringWeeklyWindows",
            )}
            actions={
              <OperationDialog
                operation="hours"
                initial={{
                  p_hours: rows(c.hours),
                  p_exceptions: rows(c.exceptions),
                }}
                label={t("editSchedule")}
              />
            }
          >
            <DataTable
              data={rows(c.hours).map((h) => ({
                ...h,
                day: [
                  t("sunday"),
                  t("monday"),
                  t("tuesday"),
                  t("wednesday"),
                  t("thursday"),
                  t("friday"),
                  t("saturday"),
                ][Number(h.weekday)],
              }))}
              columns={[
                { key: "day", label: t("day") },
                { key: "opens_at", label: t("opens") },
                { key: "closes_at", label: t("closes") },
              ]}
            />
            <div className="mt-6">
              <DataTable
                data={rows(c.exceptions)}
                columns={[
                  { key: "local_date", label: t("exceptionDate") },
                  { key: "closed", label: t("closed"), kind: "boolean" },
                  { key: "opens_at", label: t("opens") },
                  { key: "closes_at", label: t("closes") },
                  { key: "reason", label: t("reason") },
                ]}
              />
            </div>
          </TablePanel>
        </TabsContent>
        <TabsContent value="payments">
          <div className="grid gap-5 lg:grid-cols-2">
            {rows(c.payment_methods).map((m) => (
              <Panel
                key={text(m.code)}
                title={label(m.code)}
                description={t("instructionsAreSnapshottedOnEachNewOrder")}
                actions={
                  <OperationDialog
                    operation="paymentSettings"
                    initial={{
                      p_method: m.code,
                      p_enabled: m.enabled,
                      p_recipient: m.recipient ?? "",
                      p_identifier: m.identifier ?? "",
                      p_instructions: m.instructions,
                    }}
                    label={t("configure")}
                  />
                }
              >
                <div className="flex flex-col gap-3">
                  <Badge variant={m.enabled ? "default" : "secondary"}>
                    {m.enabled ? t("enabled") : t("disabled")}
                  </Badge>
                  <p className="text-sm">
                    {t("recipientValue", {
                      v0: text(m.recipient, "Not configured"),
                    })}
                  </p>
                  <p className="text-sm">
                    {t("identifierValue", {
                      v0: text(m.identifier, "Not configured"),
                    })}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {text(m.instructions, t("noCustomInstructions"))}
                  </p>
                </div>
              </Panel>
            ))}
          </div>
        </TabsContent>
        <TabsContent value="kitchen">
          <Panel
            title={t("equipmentEstimates")}
            description={t(
              "initialDefaultsAreAssumptionsReplaceThemWithMeasuredSafe",
            )}
            actions={
              <OperationDialog
                operation="kitchenSettings"
                initial={s}
                label={t("editKitchen")}
              />
            }
          >
            {summary([
              "basket_count",
              "basket_capacity",
              "cook_seconds",
              "recovery_seconds",
              "pack_seconds",
              "max_wait_minutes",
            ])}
          </Panel>
        </TabsContent>
        <TabsContent value="policies">
          <Panel
            title={t("reservationsTrackingPriority")}
            description={t(
              "theseRulesApplyToFutureOrdersHistoricalOrderSnapshots",
            )}
            actions={
              <OperationDialog
                operation="policies"
                initial={s}
                label={t("editPolicies")}
              />
            }
          >
            {summary([
              "reservation_minutes",
              "review_minutes",
              "tracking_hours",
              "tracking_starts_at",
              "queue_policy",
            ])}
            <Alert>
              <AlertDescription>
                {t("aDeclaredTransferIsNeverAutoReleasedOverdueReview")}{" "}
              </AlertDescription>
            </Alert>
          </Panel>
        </TabsContent>
        <TabsContent value="brand">
          <Panel
            title={t("websiteBrandContent")}
            description={t(
              "theStorefrontMustConsumeThisPublicContentToReflect",
            )}
            actions={
              <OperationDialog
                operation="brand"
                initial={publicContent}
                label={t("editPublicContent")}
              />
            }
          >
            <ItemGroup>
              {[
                "headline",
                "description",
                "logo_url",
                "contact",
                "instagram_url",
                "allergen_notice",
                "cancellation_policy",
              ].map((key) => (
                <Item key={key}>
                  <ItemContent>
                    <ItemTitle>
                      {key === "logo_url" ? t("logo") : label(key)}
                    </ItemTitle>
                    <ItemDescription>
                      {key === "logo_url" && publicContent[key] ? (
                        // The shared upload control also preserves existing external image URLs.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={text(publicContent[key])}
                          alt={t("businessLogo")}
                          width={96}
                          height={96}
                          className="size-24 object-contain"
                        />
                      ) : (
                        text(publicContent[key], t("notConfigured"))
                      )}
                    </ItemDescription>
                  </ItemContent>
                </Item>
              ))}
            </ItemGroup>
          </Panel>
        </TabsContent>
        <TabsContent value="messages">
          <TablePanel
            title={t("transactionalMessages")}
            description={t("noPromotionsOrPaidMetaTemplatesTheMandatoryZelle")}
            actions={
              <OperationDialog operation="template" label={t("addMessage")} />
            }
          >
            <DataTable
              data={rows(c.templates)}
              columns={[
                { key: "event_type", label: t("event"), kind: "label" },
                { key: "body", label: t("message") },
                { key: "enabled", label: t("enabled"), kind: "boolean" },
              ]}
              actions={(template) => (
                <OperationDialog
                  operation="template"
                  initial={{
                    p_event_type: template.event_type,
                    p_body: template.body,
                    p_enabled: template.enabled,
                  }}
                  label={t("editMessage")}
                />
              )}
            />
          </TablePanel>
        </TabsContent>
      </Tabs>
    </>
  );
}
