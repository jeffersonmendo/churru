/** Brand artwork is a flavor overview, not a stock or price snapshot. */
const flavors = {
  churros: [
    { image: "/churro-cheese.png", en: "Cheese", es: "Queso" },
    {
      image: "/churro-ham-and-cheese.png",
      en: "Ham & cheese",
      es: "Jamón con queso",
    },
    {
      image: "/churro-guava.png",
      en: "Guava & cheese",
      es: "Bocadillo con queso",
    },
  ],
  drinks: [
    { image: "/drink-coca-cola.png", en: "Coca-Cola", es: "Coca-Cola" },
    { image: "/drink-sprite.png", en: "Sprite", es: "Sprite" },
    {
      image: "/drink-fanta-orange.png",
      en: "Fanta Orange",
      es: "Fanta naranja",
    },
    {
      image: "/drink-maltin-polar.png",
      en: "Maltín Polar",
      es: "Maltín Polar",
    },
  ],
  sauces: [
    { image: "/sauce-guasacaca.png", en: "Guasacaca", es: "Guasacaca" },
    { image: "/sauce-pink.png", en: "Pink sauce", es: "Salsa rosada" },
    { image: "/sauce-corn.png", en: "Corn sauce", es: "Salsa de maíz" },
  ],
};
export function flavorShowcase(category: string, locale: string) {
  const items = flavors[category as keyof typeof flavors];
  return (
    items?.map((item) => ({
      image: item.image,
      name: locale === "es" ? item.es : item.en,
    })) ?? []
  );
}
