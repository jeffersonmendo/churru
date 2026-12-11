import { flavorShowcase } from "./showcase";

const positions = [
  "cheese",
  "drink",
  "guava",
  "pink-sauce",
  "green-sauce",
] as const;
const roles = [
  { id: "churro-first", category: "churros", flavorOffset: 0 },
  { id: "drink", category: "drinks", flavorOffset: 0 },
  { id: "churro-second", category: "churros", flavorOffset: 2 },
  { id: "sauce-second", category: "sauces", flavorOffset: 1 },
  { id: "sauce-first", category: "sauces", flavorOffset: 0 },
] as const;

/** Stable product identities swap flavor and surrounding slot in the same frame. */
export function heroFrame(cycle: number, locale: string) {
  const frame = Math.max(0, Math.floor(cycle));
  return roles.map((role, index) => {
    const flavors = flavorShowcase(role.category, locale);
    return {
      id: role.id,
      category: role.category,
      position: positions[(index + frame) % positions.length],
      ...flavors[(frame + role.flavorOffset) % flavors.length],
    };
  });
}
