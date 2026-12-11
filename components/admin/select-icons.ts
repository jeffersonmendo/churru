import type { IconSvgElement } from "@hugeicons/react";
import {
  PackageIcon,
  MenuRestaurantIcon,
  Layers01Icon,
  Calendar03Icon,
  UserGroupIcon,
  Settings01Icon,
  CreditCardIcon,
  CheckmarkCircle02Icon,
  Cancel01Icon,
  Clock01Icon,
  Wallet01Icon,
  Mail01Icon,
  Notification01Icon,
  FilterHorizontalIcon,
  Folder01Icon,
  ArrowDataTransferHorizontalIcon,
  SearchDollarIcon,
  UserQuestion01Icon,
  UserWarning01Icon,
  MoneyRemove01Icon,
  MoneyAdd01Icon,
  Copy01Icon,
  CalendarClockIcon,
  ClockAlertIcon,
  ColorsIcon,
  Car01Icon,
  CarParking01Icon,
  MoreHorizontalIcon,
} from "@hugeicons/core-free-icons";

const statusIcons: Record<string, IconSvgElement> = {
  payment_missing: SearchDollarIcon,
  payer_request: UserQuestion01Icon,
  payer_mismatch: UserWarning01Icon,
  underpayment: MoneyRemove01Icon,
  overpayment: MoneyAdd01Icon,
  possible_duplicate: Copy01Icon,
  late_payment: CalendarClockIcon,
  review_overdue: ClockAlertIcon,
  vehicle_color: ColorsIcon,
  vehicle_model: Car01Icon,
  vehicle_details: CarParking01Icon,
  order_delay: Clock01Icon,
  preparation_issue: MenuRestaurantIcon,
  packing_issue: PackageIcon,
  pickup_issue: UserGroupIcon,
  other: MoreHorizontalIcon,
  all: FilterHorizontalIcon,
  queued: Clock01Icon,
  paid: CheckmarkCircle02Icon,
  unpaid: Wallet01Icon,
  review: CreditCardIcon,
  partial: Wallet01Icon,
  blocked: Cancel01Icon,
  active: CheckmarkCircle02Icon,
  temporarily_unavailable: Clock01Icon,
  awaiting_payment: Clock01Icon,
  payment_review: CreditCardIcon,
  confirmed: CheckmarkCircle02Icon,
  completed: CheckmarkCircle02Icon,
  delivered: CheckmarkCircle02Icon,
  cancelled: Cancel01Icon,
  expired: Clock01Icon,
  no_show: UserGroupIcon,
  open: CheckmarkCircle02Icon,
  closed: Cancel01Icon,
  paused: Clock01Icon,
  sold_out: PackageIcon,
  cash: Wallet01Icon,
  zelle: CreditCardIcon,
  restock: PackageIcon,
  adjustment: Layers01Icon,
  waste: Cancel01Icon,
  internal_use: UserGroupIcon,
  customer: UserGroupIcon,
  fixed: PackageIcon,
  preparing: MenuRestaurantIcon,
  packing: PackageIcon,
  ready: CheckmarkCircle02Icon,
  accept: CheckmarkCircle02Icon,
  cancel: Cancel01Icon,
  retry: ArrowDataTransferHorizontalIcon,
  sent: Mail01Icon,
  skip: Cancel01Icon,
  pending: Clock01Icon,
  failed: Cancel01Icon,
  declarations: CreditCardIcon,
  payments: CreditCardIcon,
  refunds: Wallet01Icon,
  issues: Notification01Icon,
  suppliers: PackageIcon,
  purchases: PackageIcon,
};
export function selectIcon(value: string, context = ""): IconSvgElement {
  if (statusIcons[value]) return statusIcons[value];
  const key = context.toLowerCase();
  if (/categor/.test(key)) return Folder01Icon;
  if (/supplier|product|component|consumable/.test(key)) return PackageIcon;
  if (/combo/.test(key)) return MenuRestaurantIcon;
  if (/date|day|weekday|time/.test(key)) return Calendar03Icon;
  if (/pay|bank/.test(key)) return CreditCardIcon;
  if (/customer|payer/.test(key)) return UserGroupIcon;
  if (/group|line|quantity|movement/.test(key)) return Layers01Icon;
  return Settings01Icon;
}
export function operationIcon(operation: string): IconSvgElement {
  if (["category"].includes(operation)) return Folder01Icon;
  if (["product", "inventory", "purchase", "production"].includes(operation))
    return PackageIcon;
  if (operation === "combo") return MenuRestaurantIcon;
  if (["plan", "hours", "eta", "extend"].includes(operation))
    return Calendar03Icon;
  if (["supplier", "customer"].includes(operation)) return UserGroupIcon;
  if (
    ["payment", "declareZelle", "paymentSettings", "review"].includes(operation)
  )
    return CreditCardIcon;
  if (["expense", "refund"].includes(operation)) return Wallet01Icon;
  if (["cancel", "revoke"].includes(operation)) return Cancel01Icon;
  return Settings01Icon;
}
