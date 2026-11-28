export const sections = [
  {
    key: "dashboard",
    name: "Overview",
    group: "Workspace",
    description: "A clear view of today's operation.",
  },
  {
    key: "orders",
    name: "Orders",
    group: "Workspace",
    description: "Every order, from reservation to pickup.",
  },
  {
    key: "kitchen",
    name: "Kitchen",
    group: "Workspace",
    description: "The queue, the baskets, and what's cooking.",
  },
  {
    key: "pickups",
    name: "Pickups",
    group: "Workspace",
    description: "Ready orders and customers waiting outside.",
  },
  {
    key: "payments",
    name: "Payments",
    group: "Workspace",
    description: "Verify received funds. Never assume a transfer arrived.",
  },
  {
    key: "products",
    name: "Products",
    group: "Catalog & stock",
    description: "Your flavors, drinks, sauces, and essentials.",
  },
  {
    key: "combos",
    name: "Combos",
    group: "Catalog & stock",
    description: "Build the combinations your customers love.",
  },
  {
    key: "inventory",
    name: "Inventory",
    group: "Catalog & stock",
    description: "Available, reserved, and committed. Always in sync.",
  },
  {
    key: "production",
    name: "Production",
    group: "Catalog & stock",
    description: "Plan a batch. Record what you actually produce.",
  },
  {
    key: "customers",
    name: "Customers",
    group: "Business",
    description: "The people who keep coming back.",
  },
  {
    key: "analytics",
    name: "Analytics",
    group: "Business",
    description: "Real sales and demand, without the guesswork.",
  },
  {
    key: "finances",
    name: "Finances",
    group: "Business",
    description: "Revenue, costs, and a clearer bottom line.",
  },
  {
    key: "purchases",
    name: "Purchases",
    group: "Business",
    description: "Suppliers, receipts, and inventory purchases.",
  },
  {
    key: "notifications",
    name: "Notifications",
    group: "Manage",
    description: "Transactional updates and delivery outcomes.",
  },
  {
    key: "settings",
    name: "Settings",
    group: "Manage",
    description: "Set the rules for a smooth day of service.",
  },
  {
    key: "audit",
    name: "Activity log",
    group: "Manage",
    description: "A history of sensitive operational changes.",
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
      : "/admin";
}
export function sectionHref(key: Section) {
  return key === "dashboard" ? "/admin" : `/admin/${key}`;
}
