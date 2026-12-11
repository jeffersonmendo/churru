import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { orderNumber } from "../lib/order-number";
import type { Reply } from "./types";

export const vehicleColors = [
  ["white", "Blanco"], ["black", "Negro"], ["gray", "Gris"],
  ["silver", "Plateado"], ["blue", "Azul"], ["red", "Rojo"],
  ["green", "Verde"], ["brown", "Marrón"], ["beige", "Beige"],
  ["yellow", "Amarillo"], ["orange", "Naranja"], ["purple", "Morado"],
  ["other", "Otro color"],
] as const;
export const vehicleBrands = [
  "Toyota", "Honda", "Ford", "Chevrolet", "Nissan", "Hyundai", "Kia",
  "Tesla", "Volkswagen", "BMW", "Mercedes-Benz", "Audi", "Jeep", "Subaru",
  "Mazda", "GMC", "Dodge", "Ram", "Lexus", "Acura", "Buick", "Chrysler",
  "Mitsubishi", "Volvo", "Infiniti", "Cadillac", "Lincoln", "Porsche",
].map((title) => [title.toLowerCase(), title] as const).concat([["other", "Otra marca"]]);

export const vehicleScreens = {
  arrival: "VEHICLE",
  vehicle_color: "VEHICLE",
  vehicle_model: "VEHICLE",
  vehicle_details: "VEHICLE",
} as const;
export type VehicleMode = keyof typeof vehicleScreens;
export const configuredVehicleFlowId = () => {
  const id = process.env.WHATSAPP_VEHICLE_FLOW_ID;
  return /^\d+$/.test(id ?? "") ? id : undefined;
};
export const isVehicleIssue = (kind: string): kind is Exclude<VehicleMode, "arrival"> =>
  ["vehicle_color", "vehicle_model", "vehicle_details"].includes(kind);

const textField = (name: string, label: string, hint: string, max: number) => ({
  type: "TextInput", name, label, required: true, "input-type": "text",
  "min-chars": 1, "max-chars": max, "helper-text": hint,
});
const selection = (name: string, label: string, options: ReadonlyArray<readonly [string, string]>) => ({
  type: "Dropdown", name, label, required: true,
  "data-source": options.map(([id, title]) => ({ id, title })),
});
const otherField = (field: string, label: string, max: number) => ({
  type: "If", condition: `\u0024{form.${field}} == 'other'`,
  then: [textField(`other_${field}`, label, "Escribe solo el dato, sin frases adicionales.", max)],
});

/** Static forms complete through the existing signed messages webhook; no data endpoint. */
export const vehicleFlowDefinition = {
  version: "6.0",
  screens: [{
      id: "VEHICLE", title: "Tu vehículo",
      terminal: true, success: true,
      data: {
        need_color: { type: "boolean", __example__: true },
        need_identity: { type: "boolean", __example__: true },
        submit_label: { type: "string", __example__: "Registrar llegada" },
      },
      layout: { type: "SingleColumnLayout", children: [{
        type: "Form", name: "vehicle",
        "init-values": { color: "", other_color: "", brand: "", other_brand: "", model: "" },
        children: [
          { type: "TextBody", text: "Completa solo los datos de tu vehículo para que podamos identificarte." },
          { type: "If", condition: "${data.need_color}", then: [
            selection("color", "Color", vehicleColors), otherField("color", "Otro color", 20),
          ] },
          { type: "If", condition: "${data.need_identity}", then: [
            selection("brand", "Marca", vehicleBrands), otherField("brand", "Otra marca", 30),
            textField("model", "Modelo", "Solo el modelo. Ejemplo: Corolla.", 40),
          ] },
          { type: "Footer", label: "${data.submit_label}",
            "on-click-action": { name: "complete", payload: Object.fromEntries(
              ["color", "other_color", "brand", "other_brand", "model"].map((field) => [field, `\u0024{form.${field}}`]),
            ) },
          },
        ],
      }] },
  }],
};
// Published flows are immutable. A content-addressed name avoids editing another
// flow or silently using an outdated form when deploying to another account.
export const vehicleFlowName = `churru_vehicle_${createHash("sha256")
  .update(JSON.stringify(vehicleFlowDefinition)).digest("hex").slice(0, 12)}`;

export function vehicleFlowPrompt(mode: VehicleMode, number: number): Reply {
  return {
    text: `🚗 *${mode === "arrival" ? "Indica tu vehículo" : "Corrige tu vehículo"}*\n\nPulsa «${mode === "arrival" ? "Registrar vehículo" : "Corregir vehículo"}» y completa el formulario. No necesitas escribir los datos en el chat.\n\n_Pedido #${orderNumber(number)}_`,
    vehicleForm: { mode, token: randomBytes(16).toString("hex") },
  };
}

export const vehicleSubmissionSchema = z.object({
  flow_token: z.string().regex(/^[a-f0-9]{32}$/),
  color: z.string().max(40).optional(),
  other_color: z.string().max(100).optional(),
  brand: z.string().max(40).optional(),
  other_brand: z.string().max(100).optional(),
  model: z.string().max(100).optional(),
});
export type VehicleSubmission = z.infer<typeof vehicleSubmissionSchema>;
const shortText = (value: string | undefined, max: number) => {
  const text = value?.trim().replace(/\s+/g, " ");
  return text && text.length <= max && /[\p{L}\p{N}]/u.test(text) &&
    !/[\p{Cc}\p{Cf}<>*_~`]/u.test(text) ? text : null;
};

/** The saved prompt selects the required fields; never trust a submitted mode/order. */
export function vehicleDescription(mode: VehicleMode, data: VehicleSubmission): string | null {
  const color = data.color === "other" ? shortText(data.other_color, 20)
    : vehicleColors.find(([id]) => id === data.color && id !== "other")?.[1];
  const brand = data.brand === "other" ? shortText(data.other_brand, 30)
    : vehicleBrands.find(([id]) => id === data.brand && id !== "other")?.[1];
  const model = shortText(data.model, 40);
  if (mode === "vehicle_color") return color || null;
  if (!brand || !model) return null;
  if (mode === "vehicle_model") return `${brand} ${model}`;
  return color ? `${brand} ${model} ${color}` : null;
}
