export const posters = {
  welcome: "/poster-how-to-order.png",
  menu: "/poster-menu.png",
  combo: "/poster-personal-combo.png",
  churros: "/poster-churro-selection.png",
  drinks: "/poster-drink-selection.png",
  sauces: "/poster-sauce-selection.png",
  payment: "/poster-payment-methods.png",
  pickup: "/poster-order-pickup.png",
  thanks: "/poster-thank-you.png",
  rating: "/poster-rating.PNG",
} as const;

export type PosterPath = (typeof posters)[keyof typeof posters];

export function posterUrl(path: PosterPath, appUrl: string) {
  if (!Object.values(posters).includes(path))
    throw new Error("Unknown bot poster.");
  const origin = new URL(appUrl);
  if (origin.protocol !== "https:" || origin.username || origin.password)
    throw new Error(
      "Configure a public HTTPS application origin for bot posters.",
    );
  return new URL(path, origin).toString();
}
