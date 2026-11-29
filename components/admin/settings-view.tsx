"use client";
import { type AdminData } from "@/lib/admin/data";
import {
  record,
  rows,
  text,
  dollars,
  label,
  type Row,
} from "@/lib/admin/format";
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
                  ? "Yes"
                  : "No"
                : text(s[key], "Not configured")}
            </ItemDescription>
          </ItemContent>
        </Item>
      ))}
    </ItemGroup>
  );
  return (
    <>
      <PageHeading
        title="A business that runs your way."
        description="Configure the operation without changing code. Sensitive changes are audited."
      />
      <Tabs defaultValue="business">
        <TabsList variant="line" className="h-auto flex-wrap">
          <TabsTrigger value="business">Business</TabsTrigger>
          <TabsTrigger value="hours">Hours</TabsTrigger>
          <TabsTrigger value="payments">Payments</TabsTrigger>
          <TabsTrigger value="kitchen">Kitchen</TabsTrigger>
          <TabsTrigger value="policies">Policies</TabsTrigger>
          <TabsTrigger value="brand">Web & brand</TabsTrigger>
          <TabsTrigger value="messages">Messages</TabsTrigger>
        </TabsList>
        <TabsContent value="business">
          <Panel
            title="Business operation"
            description="Closing or pausing new orders does not cancel existing orders."
            actions={
              <OperationDialog
                operation="business"
                initial={{
                  ...s,
                  tax_rate_bps:
                    s.tax_rate_bps === null ? "" : dollars(s.tax_rate_bps),
                }}
                label="Edit operation"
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
              Confirmed tax rate:{" "}
              {s.tax_rate_bps === null
                ? "Not configured"
                : `${dollars(s.tax_rate_bps)}%`}
            </p>
          </Panel>
        </TabsContent>
        <TabsContent value="hours">
          <TablePanel
            title="California operating hours"
            description="Date exceptions take priority over the recurring weekly windows."
            actions={
              <OperationDialog
                operation="hours"
                initial={{
                  p_hours: rows(c.hours),
                  p_exceptions: rows(c.exceptions),
                }}
                label="Edit schedule"
              />
            }
          >
            <DataTable
              data={rows(c.hours).map((h) => ({
                ...h,
                day: [
                  "Sunday",
                  "Monday",
                  "Tuesday",
                  "Wednesday",
                  "Thursday",
                  "Friday",
                  "Saturday",
                ][Number(h.weekday)],
              }))}
              columns={[
                { key: "day", label: "Day" },
                { key: "opens_at", label: "Opens" },
                { key: "closes_at", label: "Closes" },
              ]}
            />
            <div className="mt-6">
              <DataTable
                data={rows(c.exceptions)}
                columns={[
                  { key: "local_date", label: "Exception date" },
                  { key: "closed", label: "Closed", kind: "boolean" },
                  { key: "opens_at", label: "Opens" },
                  { key: "closes_at", label: "Closes" },
                  { key: "reason", label: "Reason" },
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
                description="Instructions are snapshotted on each new order."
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
                    label="Configure"
                  />
                }
              >
                <div className="flex flex-col gap-3">
                  <Badge variant={m.enabled ? "default" : "secondary"}>
                    {m.enabled ? "Enabled" : "Disabled"}
                  </Badge>
                  <p className="text-sm">
                    Recipient: {text(m.recipient, "Not configured")}
                  </p>
                  <p className="text-sm">
                    Identifier: {text(m.identifier, "Not configured")}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {text(m.instructions, "No custom instructions.")}
                  </p>
                </div>
              </Panel>
            ))}
          </div>
        </TabsContent>
        <TabsContent value="kitchen">
          <Panel
            title="Equipment & estimates"
            description="Initial defaults are assumptions. Replace them with measured, safe operating values."
            actions={
              <OperationDialog
                operation="kitchenSettings"
                initial={s}
                label="Edit kitchen"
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
            title="Reservations, tracking & priority"
            description="These rules apply to future orders. Historical order snapshots are preserved."
            actions={
              <OperationDialog
                operation="policies"
                initial={s}
                label="Edit policies"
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
                A declared transfer is never auto-released. Overdue review is
                escalated for administrative resolution.
              </AlertDescription>
            </Alert>
          </Panel>
        </TabsContent>
        <TabsContent value="brand">
          <Panel
            title="Website & brand content"
            description="The storefront must consume this public content to reflect these settings."
            actions={
              <OperationDialog
                operation="brand"
                initial={publicContent}
                label="Edit public content"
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
                      {key === "logo_url" ? "Logo" : label(key)}
                    </ItemTitle>
                    <ItemDescription>
                      {key === "logo_url" && publicContent[key] ? (
                        // The shared upload control also preserves existing external image URLs.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={text(publicContent[key])}
                          alt="Business logo"
                          width={96}
                          height={96}
                          className="size-24 object-contain"
                        />
                      ) : (
                        text(publicContent[key], "Not configured")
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
            title="Transactional messages"
            description="No promotions or paid Meta templates. The mandatory Zelle safety warning cannot be removed by editing these texts."
            actions={
              <OperationDialog operation="template" label="Add message" />
            }
          >
            <DataTable
              data={rows(c.templates)}
              columns={[
                { key: "event_type", label: "Event" },
                { key: "body", label: "Message" },
                { key: "enabled", label: "Enabled", kind: "boolean" },
              ]}
              actions={(t) => (
                <OperationDialog
                  operation="template"
                  initial={{
                    p_event_type: t.event_type,
                    p_body: t.body,
                    p_enabled: t.enabled,
                  }}
                  label="Edit message"
                />
              )}
            />
          </TablePanel>
        </TabsContent>
      </Tabs>
    </>
  );
}
