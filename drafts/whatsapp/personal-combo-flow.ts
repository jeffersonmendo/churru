import { money, type Group, type Menu } from "../../bot/types";

export const personalComboFlowName = "churru_personal_combo_draft";

/** Preview-only catalog snapshot. Deliberately not imported by any bot runtime. */
export function buildPersonalComboFlow(menu: Menu) {
  const matches = menu.combos.filter((combo) => combo.name.trim().toLowerCase() === "combo personal");
  if (matches.length !== 1) throw new Error("Expected exactly one Combo Personal in the catalog.");
  const combo = matches[0];
  const category = (group: Group) => {
    const slugs = new Set(group.options.map((option) => {
      const product = menu.products.find((item) => item.id === option.product_id);
      return menu.categories.find((item) => item.id === product?.category_id)?.slug;
    }));
    return slugs.size === 1 ? [...slugs][0] : undefined;
  };
  const group = (slug: string, count: number) => {
    const groups = combo.groups.filter((item) => item.selection_mode === "customer" && category(item) === slug);
    if (groups.length !== 1 || groups[0].quantity !== count || !groups[0].allow_repeats)
      throw new Error(`Combo Personal must allow ${count} selections with repeats in ${slug}.`);
    const value = groups[0];
    if (!value.options.some((option) => menu.products.some((item) => item.id === option.product_id && item.available)))
      throw new Error(`No available catalog options for ${slug}; do not invent stock for a preview.`);
    return value;
  };
  const churros = group("churros", 2);
  const drinks = group("drinks", 1);
  const sauces = group("sauces", 2);
  const fields = [
    { screen: "CHURROS", name: "churro_1", label: "Primer churro", group: churros },
    { screen: "CHURROS", name: "churro_2", label: "Segundo churro", group: churros },
    { screen: "DRINK", name: "drink", label: "Tu bebida", group: drinks },
    { screen: "SAUCES", name: "sauce_1", label: "Primera salsa", group: sauces },
    { screen: "SAUCES", name: "sauce_2", label: "Segunda salsa", group: sauces },
  ];
  const select = (field: typeof fields[number]) => ({
    type: "Dropdown", name: field.name, label: field.label, required: true,
    "data-source": field.group.options.map((option) => {
      const product = menu.products.find((item) => item.id === option.product_id);
      if (!product) throw new Error("Combo option references a missing product.");
      return {
        id: product.id,
        title: Array.from(product.name).slice(0, 30).join(""),
        description: product.name,
        metadata: !product.available ? "Agotado" : option.unit_total_cents == null
          ? "Por confirmar" : money(option.unit_total_cents),
        enabled: product.available,
        "on-select-action": { name: "update_data", payload: { [`${field.name}_label`]: product.name } },
      };
    }),
  });
  const steps = [
    { id: "CHURROS", title: "Elige tus churros", next: "DRINK", button: "Elegir bebida",
      intro: "Combo Personal: 2 churros, 1 bebida y 2 salsas. Elige cada churro; puedes repetir tu favorito." },
    { id: "DRINK", title: "Elige tu bebida", next: "SAUCES", button: "Elegir salsas",
      intro: "Elige una bebida. Los importes de las opciones son precios por unidad, no cargos adicionales al combo." },
    { id: "SAUCES", title: "Elige tus salsas", next: "REVIEW", button: "Revisar selección",
      intro: "Elige tus dos salsas. Puedes repetir la misma." },
  ];
  return {
    version: "6.0",
    routing_model: { CHURROS: ["DRINK"], DRINK: ["SAUCES"], SAUCES: ["REVIEW"], REVIEW: [] },
    screens: [
      ...steps.map((step) => {
        const inputs = fields.filter((field) => field.screen === step.id);
        return {
          id: step.id, title: step.title,
          data: Object.fromEntries(inputs.map((field) => [
            `${field.name}_label`, { type: "string", __example__: field.label },
          ])),
          layout: { type: "SingleColumnLayout", children: [{
            type: "Form", name: `choose_${step.id.toLowerCase()}`,
            children: [
              { type: "TextBody", text: step.intro },
              ...(step.id === "CHURROS" ? [{ type: "TextCaption", text: "Borrador de demostración: no registra pedidos ni reserva productos." }] : []),
              ...inputs.map(select),
              { type: "Footer", label: step.button,
                "on-click-action": { name: "navigate", next: { type: "screen", name: step.next }, payload: {} },
              },
            ],
          }] },
        };
      }),
      {
        id: "REVIEW", title: "Revisa tu combo", terminal: true, success: true, data: {},
        layout: { type: "SingleColumnLayout", children: [
          { type: "TextHeading", text: "Combo Personal" },
          ...fields.flatMap((field) => [
            { type: "TextCaption", text: field.label },
            { type: "TextBody", text: `\u0024{screen.${field.screen}.data.${field.name}_label}` },
          ]),
          { type: "TextBody", text: "Esta es una vista previa. No se creará un pedido ni se realizará ningún cobro. El precio y la disponibilidad se confirmarían al activar la integración." },
          { type: "Footer", label: "Finalizar vista previa", "on-click-action": {
            name: "complete", payload: {
              draft_only: true,
              combo_id: combo.id,
              ...Object.fromEntries(fields.map((field) => [field.name, `\u0024{screen.${field.screen}.form.${field.name}}`])),
            },
          } },
        ] },
      },
    ],
  };
}
