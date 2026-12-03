export const sections = [
  {
    key: "service",
    name: "Service",
    group: "Workspace",
    description:
      "Confirm orders, verify payments, and manage preparation and pickup.",
  },
  {
    key: "dashboard",
    name: "Overview",
    group: "Workspace",
    description: "View sales, orders, and pending tasks.",
  },
  {
    key: "orders",
    name: "Orders",
    group: "Workspace",
    description: "Review orders and manage payments, preparation, and pickup.",
  },
  {
    key: "kitchen",
    name: "Kitchen",
    group: "Workspace",
    description: "Move orders from preparing to packing and ready for pickup.",
  },
  {
    key: "pickups",
    name: "Pickups",
    group: "Workspace",
    description: "Collect outstanding balances and hand over ready orders.",
  },
  {
    key: "payments",
    name: "Payments",
    group: "Workspace",
    description: "Verify transfers and review payment issues and refunds.",
  },
  {
    key: "products",
    name: "Products",
    group: "Catalog & stock",
    description: "Manage products, categories, costs, and availability.",
  },
  {
    key: "combos",
    name: "Combos",
    group: "Catalog & stock",
    description: "Configure combo prices, selection groups, and components.",
  },
  {
    key: "inventory",
    name: "Inventory",
    group: "Catalog & stock",
    description: "Check stock balances and record inventory adjustments.",
  },
  {
    key: "production",
    name: "Production",
    group: "Catalog & stock",
    description: "Plan production and record completed units.",
  },
  {
    key: "customers",
    name: "Customers",
    group: "Business",
    description: "View customer details and purchase history.",
  },
  {
    key: "analytics",
    name: "Analytics",
    group: "Business",
    description: "Review sales, product performance, and service times.",
  },
  {
    key: "finances",
    name: "Finances",
    group: "Business",
    description: "Review revenue, costs, expenses, and estimated profit.",
  },
  {
    key: "purchases",
    name: "Purchases",
    group: "Business",
    description: "Manage suppliers and record inventory purchases.",
  },
  {
    key: "notifications",
    name: "Notifications",
    group: "Manage",
    description: "Review message delivery and resolve failed notifications.",
  },
  {
    key: "settings",
    name: "Settings",
    group: "Manage",
    description: "Configure the business, payments, hours, and language.",
  },
  {
    key: "audit",
    name: "Activity log",
    group: "Manage",
    description: "Review recorded changes, staff actions, and reasons.",
  },
] as const;
export type Section = (typeof sections)[number]["key"];
export type StaffRole = "owner" | "admin" | "kitchen" | "pickup";
export function canAccess(role: StaffRole, section: Section) {
  return (
    role === "owner" ||
    role === "admin" ||
    (role === "kitchen" && section === "kitchen") ||
    (role === "pickup" && section === "pickups")
  );
}
export function homeFor(role: StaffRole) {
  return role === "kitchen"
    ? "/admin/kitchen"
    : role === "pickup"
      ? "/admin/pickups"
      : "/admin/service";
}
export function sectionHref(key: Section) {
  return key === "dashboard" ? "/admin" : `/admin/${key}`;
}
