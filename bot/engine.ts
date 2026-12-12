import { orderNumber as displayOrderNumber } from "../lib/order-number";
import { webCartReference } from "../lib/cart-handoff";
import defaults from "./message-defaults.json";
import { MAX_ORDER_COMBOS, comboCount, lineQuantityLimit, validOrderQuantities } from "../lib/order-limits";
import { createHash, randomBytes } from "node:crypto";
import {
  json,
  money,
  RpcError,
  type Backend,
  type Combo,
  type Context,
  type Inbound,
  type Item,
  type Menu,
  type Order,
  type Quote,
  type Reply,
  type Snapshot,
  type Turn,
} from "./types";
import {
  label,
  plain,
  readyForArrival,
  selectionTitle,
  selectionProductName,
  priceSummary,
  businessHours,
  time,
} from "./presentation";
import { posters } from "./posters";
import { feedbackPrompt } from "./feedback";
import { isTextIssue, issueActionTitle, issueResponsePrompt, issueAcknowledgement, payerCorrectionPrompt, validPaymentSearchResponse } from "./issues";
import { configuredVehicleFlowId, isVehicleIssue, vehicleDescription, vehicleFlowPrompt, type VehicleMode } from "./vehicle-flow";

const words = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
type Option = [value: string, title: string, description?: string];
const active = (order: Order) =>
  ["awaiting_payment", "payment_review", "confirmed"].includes(order.status);
const payerPrompt =
  "*Indica el titular de la transferencia* 👤\n\nEscribe solo el nombre completo del titular, tal como aparece en Zelle.\n_Ejemplo: Jefferson López._";
const orderLimitMessage = `Puedes pedir hasta ${MAX_ORDER_COMBOS} combos en este pedido.`;
const orderLimitReachedMessage = `Llegaste al máximo de ${MAX_ORDER_COMBOS} combos en este pedido. Continúa al pago desde el resumen. Si necesitas más, podrás hacer otro pedido por separado después, según disponibilidad.`;

/** Drafts retain chronological runs for undo; completed items use unique lines. */
const compactSelections = (
  selections: Item["selections"],
): Item["selections"] => {
  const grouped = new Map<string, Item["selections"][number]>();
  for (const selection of selections) {
    const key = `${selection.group_id}:${selection.product_id}`;
    const previous = grouped.get(key);
    if (previous) previous.quantity += selection.quantity;
    else grouped.set(key, { ...selection });
  }
  return [...grouped.values()];
};

/** The database owns prices, availability, reservations and bank verification. */
export async function advance(
  backend: Backend,
  input: Inbound,
  snapshot: Snapshot,
  token: string,
): Promise<Turn> {
  const expired = Date.parse(snapshot.session.expires_at) <= Date.now();
  const context: Context = expired
    ? {}
    : structuredClone(snapshot.session.context);
  delete (context as Context & { pending?: unknown }).pending;
  let state = expired ? "welcome" : snapshot.session.state;
  if (state === "selection" && context.prompt) {
    if (context.prompt.image === posters.drinks) delete context.prompt.image;
    if (context.prompt.introImage === posters.drinks) delete context.prompt.introImage;
  }
  const commandKey = (action: string) =>
    `wa:${createHash("sha256").update(input.id).digest("hex")}:${action}`;
  if (snapshot.customer.blocked) {
    const result = (await backend.rpc("bot_block_notice", {
      p_key: commandKey("blocked"),
      p_phone: input.phone,
    })) as { notify?: boolean };
    return {
      state: "blocked",
      context: {},
      replies: result.notify
        ? [
            {
              text: "No puedes realizar nuevos pedidos con esta cuenta. No se procesarán más solicitudes por este chat.",
            },
          ]
        : [],
    };
  }
  const legacy = context as Context & { human?: boolean };
  if (legacy.human || state === "human" || state === "blocked") {
    delete legacy.human;
    delete context.prompt;
    state = "welcome";
  }
  if (context.prompt?.choices)
    context.prompt.choices = context.prompt.choices.filter(
      (c) => c.value !== "help",
    );
  const menu = (await backend.rpc(
    "get_menu",
    undefined as never,
  )) as unknown as Menu;
  const key = (action: string) =>
    `wa:${createHash("sha256").update(input.id).digest("hex")}:${action}`;
  const rpc = async <T>(
    name: Parameters<Backend["rpc"]>[0],
    args: Parameters<Backend["rpc"]>[1],
  ) => (await backend.rpc(name, args)) as unknown as T;
  const say = (
    text: string,
    options: Option[] = [],
    next = state,
    image?: Reply["image"],
  ): Turn => {
    state = next;
    const nonce = randomBytes(6).toString("hex");
    const reply: Reply = {
      text,
      ...(image ? { image } : {}),
      ...(options.length
        ? {
            choices: options.map(([value, title, description], i) => ({
              id: `${nonce}:${i}`,
              title,
              value,
              ...(description ? { description } : {}),
            })),
          }
        : {}),
    };
    context.prompt = reply;
    return { state, context, replies: [reply] };
  };
  const askVehicle = (mode: VehicleMode, next: string, number: number): Turn => {
    if (!configuredVehicleFlowId())
      return mode === "arrival"
        ? say(`🚗 *Indica tu vehículo*\n\nEscribe solo la marca, el modelo y el color, en un mensaje.\n_Ejemplo: Toyota Corolla blanco._\n\n_Pedido #${displayOrderNumber(number)}_`, [], next)
        : say(issueResponsePrompt(mode, number), [], next);
    state = next;
    const reply = vehicleFlowPrompt(mode, number);
    context.prompt = reply;
    return { state, context, replies: [reply] };
  };
  const askIssue = (kind: string, number: number): Turn =>
    isVehicleIssue(kind)
      ? askVehicle(kind, "issue_response", number)
      : say(issueResponsePrompt(kind, number), [], "issue_response");
  const statusText = () => {
    switch (menu.business.status) {
      case "open":
        return "🟢 *Estamos abiertos*\nAl revisar tu pedido te mostraremos la hora estimada de recogida.";
      case "closed":
        return "🔴 *Cerrado*\nPor ahora no aceptamos nuevos pedidos. Puedes consultar el menú y nuestra información.";
      case "paused":
        return "⏸️ *Pedidos pausados*\nEstamos atendiendo los pedidos recibidos. Por ahora no aceptamos pedidos nuevos.";
      case "sold_out":
        return "🧡 *Agotado por el momento*\nGracias por elegirnos. Seguimos atendiendo los pedidos ya confirmados.";
      default:
        return "⏳ *Disponibilidad temporalmente reservada*\nPuedes consultar el menú y volver a revisar más tarde.";
    }
  };
  const welcome = () => {
    const hasOrders = snapshot.orders.some(active);
    const hasBag = !!context.items?.length || !!context.draft;
    const open = menu.business.status === "open" && !snapshot.customer.blocked;
    const greeting = snapshot.last_order_items.length
      ? `¡Qué bueno tenerte de vuelta en *${plain(menu.business.name)}*!`
      : `¡Hola! Bienvenido a *${plain(menu.business.name)}*`;
    const options: Option[] = open
      ? [
          [hasBag ? "bag" : "new", hasBag ? "Retomar pedido" : "Hacer pedido"],
          ...(hasOrders
            ? ([["orders", "Ver pedido activo"]] as Option[])
            : snapshot.last_order_items.length
              ? ([["repeat", "Repetir último"]] as Option[])
              : ([["menu", "Ver menú"]] as Option[])),
          ["more", "Más opciones"],
        ]
      : [
          ["menu", "Ver menú"],
          ["more", "Más opciones"],
          ...(hasOrders ? ([["orders", "Ver pedido activo"]] as Option[]) : []),
        ];
    return say(
      `${greeting} 🧡\nChurros rellenos, preparados al momento.\n\n${statusText()}${snapshot.customer.blocked ? "\nTu cuenta necesita revisión del equipo antes de crear otro pedido. Pulsa «Más opciones» para contactarnos." : ""}\n\nUsa los botones para avanzar. Cuando te pidamos un dato, responde solo con ese dato.\n\nElige cómo quieres continuar 👇`,
      options,
      "welcome",
      posters.welcome,
    );
  };
  const quantityPrompt = () => {
    const maximum = lineQuantityLimit(context.items ?? [], context.itemIndex ?? -1);
    const current = context.items?.[context.itemIndex ?? -1]?.quantity ?? 1;
    if (maximum <= 1 && current === 1)
      return `Tu pedido ya alcanzó el máximo de ${MAX_ORDER_COMBOS} combos. Esta selección tiene un solo combo, así que no puedes aumentar su cantidad.\nPara liberar espacio, reduce o elimina otro combo.\nPulsa «Cancelar» para volver al resumen.`;
    if (maximum === 1)
      return `🔢 Escribe *1* para dejar esta selección en un solo combo sin superar el máximo de ${MAX_ORDER_COMBOS} por pedido.\nPulsa «Cancelar» para volver sin cambiar la cantidad.`;
    return maximum > 0
      ? `🔢 Escribe la cantidad de combos para esta selección (1–${maximum}).\n_Ejemplo: ${Math.min(2, maximum)}._\n${orderLimitMessage}\nPulsa «Cancelar» para volver sin cambiar la cantidad.`
      : `Tu pedido ya alcanzó el máximo de ${MAX_ORDER_COMBOS} combos sin contar esta selección. Reduce o elimina otro combo antes de cambiar esta cantidad.\nPulsa «Cancelar» para volver al resumen.`;
  };
  const chooseCombo = () => {
    const adding = !!context.items?.length && context.editingIndex === undefined;
    const title = adding ? "Agrega otro combo" : "Elige tu combo";
    const available = menu.combos.filter((c) => c.available);
    const options: Option[] = available.map((c) => [
      `combo:${c.id}`,
      plain(c.name),
    ]);
    if (!options.length)
      return say(
        "😔 *No hay combos disponibles ahora.*\nTu bolsa se conserva. Puedes consultar el menú o volver al inicio.",
        [
          ["menu", "Ver menú"],
          ["home", "Inicio"],
        ],
        "welcome",
      );
    return say(
      `*${title}* 🛍️${adding ? `\nYa tienes ${comboCount(context.items!)} de ${MAX_ORDER_COMBOS} combos en tu pedido.` : ""}\n\n${available
        .map((c) => {
          const contents = c.groups
            .map((g) => {
              const categories = new Set(
                g.options.map((o) => {
                  const product = menu.products.find(
                    (p) => p.id === o.product_id,
                  );
                  return menu.categories.find(
                    (category) => category.id === product?.category_id,
                  )?.slug;
                }),
              );
              const category =
                categories.size === 1 ? [...categories][0] : undefined;
              const name =
                category === "churros"
                  ? "churro"
                  : category === "drinks"
                    ? "bebida"
                    : category === "sauces"
                      ? "salsa"
                      : null;
              return `${g.quantity} ${name ? `${name}${g.quantity > 1 ? "s" : ""}` : plain(g.name)}`;
            })
            .join(" + ");
          return `*${plain(c.name)} · desde ${c.min_price_cents == null ? "Precio por confirmar" : money(c.min_price_cents)}*\n${contents}`;
        })
        .join(
          "\n\n",
        )}\n\nPersonaliza tus sabores. El precio final depende de tu selección.`,
      [...options, ...(context.items?.length ? ([["cancel_edit", "Cancelar"]] as Option[]) : [])],
      "combo",
      posters.combo,
    );
  };
  const groups = (combo: Combo) =>
    combo.groups.filter((g) => g.selection_mode !== "fixed");
  const currentOrder = () =>
    snapshot.orders.find((o) => o.id === context.orderId);
  // Keep a way to report a late transfer without exposing historical orders.
  const recoverablePayment = (order: Order) =>
    order.id === snapshot.orders[0]?.id &&
    order.status === "expired" &&
    order.payment_method === "zelle";
  const selectOrder = (order: Order) => {
    context.orderId = order.id;
    context.declarationId = order.pending_declaration_id ?? undefined;
  };
  const review = async (): Promise<Turn> => {
    if (!context.items?.length) return chooseCombo();
    context.quote = await rpc<Quote>("quote_cart", {
      p_items: json(context.items),
    });
    const summary = priceSummary(context.quote.items);
    const count = comboCount(context.items);
    const valid = validOrderQuantities(context.items);
    const limitNote = !valid
      ? `\n\n⚠️ ${orderLimitMessage} Edita tu pedido antes de continuar.`
      : count === MAX_ORDER_COMBOS
        ? `\n\n${orderLimitReachedMessage}`
        : "";
    return say(
      `*Revisa tu pedido* 🛍️\n\n${summary}\n\n🛍️ *Total de combos: ${count}*${limitNote}\n\n💰 *Total: ${money(context.quote.total_cents)}*\n_Impuestos aplicables incluidos._\n🕒 Recogida estimada: *${time(context.quote.estimated_ready_at, menu.business.timezone)}*\n\n_Los productos se reservan al elegir cómo pagar. La estimación se actualiza cuando el pedido entra a cocina._`,
      [
        ...(valid ? ([["checkout", "Continuar al pago"]] as Option[]) : []),
        ...(valid && count < MAX_ORDER_COMBOS ? ([["add", "Agregar otro combo"]] as Option[]) : []),
        ["edit", "Editar pedido"],
      ],
      "review",
    );
  };
  const itemSummary = (note?: string, confirmation?: "customize" | "remove_item"): Promise<Turn> | Turn => {
    const index = context.itemIndex ?? -1;
    const item = context.items?.[index];
    if (!item) return review();
    const combo = menu.combos.find((combo) => combo.id === item.combo_id);
    const contents = compactSelections(item.selections).map((selection) =>
      `• ${selection.quantity * item.quantity} × ${plain(menu.products.find((product) => product.id === selection.product_id)?.name ?? "Producto")}`,
    ).join("\n");
    const maximum = lineQuantityLimit(context.items!, index);
    const canChangeQuantity = maximum > 0 && (maximum > 1 || item.quantity !== 1);
    const question = confirmation === "customize"
      ? "Vas a elegir de nuevo los churros, la bebida y las salsas de este combo. Conservaremos tu selección actual hasta que termines.\n\n¿Quieres comenzar los cambios?"
      : confirmation === "remove_item"
        ? item.quantity > 1
          ? `¿Quieres eliminar estos ${item.quantity} combos de tu pedido?`
          : "¿Quieres eliminar este combo de tu pedido?"
        : "¿Qué quieres cambiar?";
    return say(
      `${note ? `${note}\n\n` : ""}✏️ *Combo ${index + 1} de tu pedido*\n\n*${item.quantity} × ${plain(combo?.name ?? "Combo")}*\n${contents}\n\n${question}`,
      confirmation ? [
        confirmation === "customize"
          ? ["confirm_customize", "Empezar cambios"]
          : ["confirm_remove_item", "Sí, eliminar"],
        ["cancel_edit", "Cancelar"],
      ] : [
        ["customize", "Cambiar selección"],
        ...(canChangeQuantity ? ([["quantity", maximum <= item.quantity ? "Reducir cantidad" : "Cambiar cantidad"]] as Option[]) : []),
        ["remove_item", "Eliminar combo"],
        ["cancel_edit", "Cancelar"],
      ],
      "item",
    );
  };
  const pick = async (): Promise<Turn> => {
    const draft = context.draft!;
    const combo = menu.combos.find((c) => c.id === draft.combo_id);
    if (!combo?.available) {
      delete context.draft;
      return say(
        "😔 *Ese combo ya no está disponible.*\nElige otro; tu pedido anterior se conserva.",
        [
          ["add", "Elegir otro combo"],
          ["bag", "Revisar pedido"],
        ],
        "welcome",
      );
    }
    const group = groups(combo).find(
      (g) =>
        draft.selections
          .filter((s) => s.group_id === g.id)
          .reduce((n, s) => n + s.quantity, 0) < g.quantity,
    );
    if (!group) {
      draft.selections = compactSelections(draft.selections);
      const next = [...(context.items ?? [])];
      if (context.editingIndex !== undefined && next[context.editingIndex])
        next[context.editingIndex] = draft;
      else next.push(draft);
      if (!validOrderQuantities(next))
        return say(`⚠️ ${orderLimitMessage} No cambiamos tu pedido. Cancela para ajustar las cantidades desde el resumen.`, [["cancel_edit", "Cancelar"]], "selection");
      context.items = next;
      delete context.draft;
      delete context.editingIndex;
      delete context.itemIndex;
      return review();
    }
    const selected = draft.selections.filter((s) => s.group_id === group.id);
    const count = selected.reduce((n, s) => n + s.quantity, 0);
    const productName = (product: Menu["products"][number]) =>
      selectionProductName(
        product.name,
        menu.categories.find((category) => category.id === product.category_id)?.slug,
      );
    const options: Option[] = group.options.flatMap((option) => {
      const product = menu.products.find(
        (p) => p.id === option.product_id && p.available,
      );
      if (
        !product ||
        (!group.allow_repeats &&
          selected.some((s) => s.product_id === product.id))
      )
        return [];
      const name = productName(product);
      const price = option.unit_total_cents == null
        ? "Precio por confirmar"
        : money(option.unit_total_cents);
      return [[
        `product:${product.id}`,
        name,
        Array.from(name).length > 24 ? `${price} · ${name}` : price,
      ]];
    });
    const productDetails = group.options
      .flatMap((option) => {
        const product = menu.products.find((p) => p.id === option.product_id);
        if (!product) return [];
        const status = !product.available
          ? option.unit_total_cents == null ? "No disponible" : "Agotado"
          : !group.allow_repeats && selected.some((s) => s.product_id === product.id)
            ? "Ya seleccionado"
            : "";
        return [
          `• ${productName(product)} — ${option.unit_total_cents == null ? "Precio por confirmar" : money(option.unit_total_cents)}${status ? ` · *${status}*` : ""}`,
        ];
      })
      .join("\n");
    if (!options.length)
      return say(
        `😔 *No quedan opciones para este paso.*\nElige otro combo para continuar. Tu bolsa se conserva.\n\n${productDetails}`,
        [["add", "Elegir otro combo"], ...(context.items?.length ? ([["cancel_edit", "Cancelar"]] as Option[]) : [])],
        "selection",
      );
    const categorySlugs = new Set(
      group.options.flatMap((option) => {
        const product = menu.products.find((p) => p.id === option.product_id);
        const category = menu.categories.find(
          (c) => c.id === product?.category_id,
        );
        return category ? [category.slug] : [];
      }),
    );
    const category =
      categorySlugs.size === 1 ? [...categorySlugs][0] : undefined;
    const title = selectionTitle(
      category,
      group.name,
      count + 1,
      group.quantity,
    );
    const details: string[] = [];
    if (group.allow_repeats && group.quantity > 1)
      details.push("Puedes repetir tu opción favorita.");
    details.push(productDetails);
    const selectedNames = compactSelections(draft.selections).map((selection) => {
      const product = menu.products.find((p) => p.id === selection.product_id);
      return `_${selection.quantity} × ${product ? productName(product) : "Producto"}_`;
    });
    const itemNumber = comboCount(context.editingIndex !== undefined
      ? (context.items ?? []).slice(0, context.editingIndex)
      : context.items ?? []);
    const itemRange = draft.quantity > 1
      ? `Combos ${itemNumber + 1}–${itemNumber + draft.quantity}`
      : `Combo ${itemNumber + 1}`;
    const itemContext = itemNumber > 0 || context.editingIndex !== undefined
      ? `_${itemRange} de tu pedido · ${plain(combo.name)}_\n`
      : "";
    const footer = selectedNames.length
      ? `${itemContext}_Tu selección hasta ahora:_\n${selectedNames.join("\n")}`
      : itemContext.trimEnd() || `_Estás armando: ${plain(combo.name)}._`;
    const turn = say(
      [
        `*${title}*${category === "churros" ? " 😋" : category === "drinks" ? " 🥤" : ""}`,
        ...details,
        footer,
      ].join("\n\n"),
      [...options, ...(context.items?.length && context.editingIndex === undefined ? ([["cancel_edit", "Cancelar"]] as Option[]) : [])],
      "selection",
      count === 0 && (category === "churros" || category === "sauces")
        ? posters[category]
        : undefined,
    );
    const reply = turn.replies[0];
    if (reply.image && (reply.choices?.length ?? 0) > 3) {
      reply.introImage = reply.image;
      delete reply.image;
    }
    return turn;
  };
  const showOrder = (order: Order): Turn => {
    if (!active(order) && !recoverablePayment(order)) return welcome();
    const options: Option[] = [];
    if (order.status === "awaiting_payment")
      options.push(["payment", "Ver pago"]);
    if (order.status === "expired" && order.payment_method === "zelle")
      options.push(["paid", "Ya realicé el pago"]);
    if (readyForArrival(order)) options.push(["arrive", "Ya llegué"]);
    const pendingIssues =
      order.issues?.filter((i) => !i.resolved_at && !i.responded_at) ?? [];
    if (order.status === "payment_review" && context.declarationId &&
      !pendingIssues.some((issue) => ["payer_request", "payer_mismatch"].includes(issue.kind)))
      options.push(["correct", "Corregir titular"]);
    for (const issue of pendingIssues)
      if (issueActionTitle(issue.kind))
        options.push([
          `${issue.kind === "underpayment" ? "issue_paid" : "issue"}:${issue.id}`,
          issueActionTitle(issue.kind)!,
        ]);
    const paymentIssue = pendingIssues.find((i) => i.kind === "underpayment");
    if (!active(order)) options.push(["home", "Inicio"]);
    return say(
      `📋 *Pedido #${displayOrderNumber(order.order_number)}*${order.items?.length ? `\n\n${priceSummary(order.items)}\n` : ""}\nEstado: *${label(order.status)}*\nCocina: *${label(order.kitchen_status)}*\n💰 Total: *${money(order.total_cents)}*\nPago: ${label(order.payment_method)} · ${label(order.payment_status)}${active(order) ? `\n🕒 Recogida estimada: *${time(order.estimated_ready_at, menu.business.timezone)}*` : ""}${paymentIssue ? `\n\n${paymentIssue.public_message}` : order.status === "payment_review" ? "\n\n🔎 Estamos verificando el pago. *NO vuelvas a transferir.*" : ""}${order.status === "expired" ? "\n\n⏳ La reserva venció. *No transfieras ahora.* Si ya pagaste, indícalo para revisión del equipo." : ""}${order.arrived_at ? "\n\n🚗 *Tu llegada ya está registrada.* Espera en tu vehículo." : ""}`,
      options,
      "order",
    );
  };
  const payment = (order: Order): Turn => {
    if (order.status !== "awaiting_payment") return showOrder(order);
    if (Date.parse(order.reservation_expires_at) <= Date.now())
      return say(
        "⏳ *Tu reserva venció.*\nNo transfieras ahora. Si ya pagaste, indícalo para que el equipo revise el ingreso y la disponibilidad.",
        [
          ...(order.payment_method === "zelle"
            ? ([["paid", "Ya realicé el pago"]] as Option[])
            : []),
          ["home", "Inicio"],
        ],
        "payment",
      );
    const change: Option[] = menu.payment_methods.some(
      (m) => m !== order.payment_method,
    )
      ? [["change", "Cambiar método"]]
      : [];
    const receipt = order.items?.length
      ? `\n\n${priceSummary(order.items)}`
      : "";
    if (order.payment_method === "cash")
      return say(
        `*Confirma tu pedido* 💵\n\nPagarás en efectivo al recoger.\nAl confirmar, enviaremos tu pedido a la cola de cocina.${receipt}\n\n_Pedido #${displayOrderNumber(order.order_number)}_\n💰 *Total: ${money(order.total_cents)}*`,
        [["cash_confirm", "Confirmar pedido"], ...change],
        "payment",
      );
    const instructions = order.payment_instructions;
    const warning = instructions.declaration_warning ?? "";
    const safety =
      "Pulsa «Ya realicé el pago» únicamente después de completar la transferencia desde tu aplicación bancaria.";
    return say(
      `*Realiza tu pago con Zelle* 🟣\n\n💰 *Importe: ${money(order.total_cents)}*\n👤 Destinatario: *${plain(instructions.recipient ?? "Consulta al equipo")}*\n📲 Número o correo:\n${(instructions.identifier ?? "Consulta al equipo").trim()}\n${instructions.instructions ? `\n${instructions.instructions}\n` : ""}\n⏳ Reserva hasta las *${time(order.reservation_expires_at, menu.business.timezone)}*.\n\n${safety}${warning && warning !== safety ? `\n${warning}` : ""}\n\n_Pedido #${displayOrderNumber(order.order_number)}_`,
      [["paid", "Ya realicé el pago"]],
      "payment",
    );
  };
  const beginArrival = (order: Order): Turn => {
    selectOrder(order);
    if (order.arrived_at)
      return say(
        defaults.customer_arrived,
        [],
        "order",
      );
    if (!readyForArrival(order)) return showOrder(order);
    return askVehicle("arrival", "vehicle", order.order_number);
  };
  const needsResponse = () => {
    const prompt = context.prompt;
    if (!prompt || (prompt.urlButton && !prompt.choices?.length)) return false;
    if (
      ["combo", "selection", "review", "edit", "item", "quantity", "method", "replace_bag"].includes(state)
    )
      return true;
    const order = currentOrder();
    if (["payment", "payer", "payer_choice", "change"].includes(state))
      return !!order &&
        (order.status === "awaiting_payment" || recoverablePayment(order));
    if (state === "correct_payer")
      return order?.status === "payment_review" && !!context.declarationId &&
        context.declarationId === order.pending_declaration_id;
    if (state === "vehicle") return !!order && readyForArrival(order);
    if (state === "issue_response") return !!context.issueId && !!openIssue(context.issueId);
    if (state === "order")
      return !!prompt.choices?.some((choice) =>
        choice.value.startsWith("issue:")
          ? !!openIssue(choice.value.slice(6))
          : choice.value.startsWith("issue_paid:")
            ? !!openIssue(choice.value.slice(11))
          : !!order && (
              (choice.value === "arrive" && readyForArrival(order)) ||
              (choice.value === "payment" && order.status === "awaiting_payment") ||
              (choice.value === "paid" && recoverablePayment(order))
            ),
      );
    return false;
  };
  const nudge = (): Turn => {
    if (state === "order") {
      const choice = context.prompt?.choices?.find((choice) =>
        choice.value.startsWith("issue:") || choice.value.startsWith("issue_paid:"));
      const request = choice ? openIssue(choice.value.slice(choice.value.indexOf(":") + 1)) : undefined;
      if (request && isTextIssue(request.issue.kind)) {
        context.issueId = request.issue.id;
        selectOrder(request.owner);
        return askIssue(request.issue.kind, request.owner.order_number);
      }
      if (request?.issue.kind === "underpayment")
        return say(request.issue.public_message, [[`issue_paid:${request.issue.id}`, "Ya pagué el saldo"]], "order");
    }
    if (state === "issue_response" && context.issueId) {
      const request = openIssue(context.issueId);
      if (request)
        return askIssue(request.issue.kind, request.owner.order_number);
    }
    // A saved prompt is not necessarily a pending decision (links and status are optional).
    if (!needsResponse()) {
      const order = currentOrder();
      return state === "order" && order && active(order)
        ? showOrder(order)
        : welcome();
    }
    if ((state === "vehicle" || state === "quantity") && context.prompt)
      return { state, context, replies: [context.prompt] };
    return {
      state,
      context,
      replies: [
        {
          text: context.prompt?.choices?.length
            ? "👆 Elige una opción para continuar. Si no ves las opciones, pulsa «Ver opciones» para mostrarlas de nuevo."
            : state === "payer"
              ? payerPrompt
              : state === "correct_payer"
                ? payerCorrectionPrompt
                : state === "quantity"
                  ? quantityPrompt()
                  : state === "issue_response"
                    ? (context.prompt?.text ??
                      "Escribe el dato solicitado para continuar.")
                    : "Para continuar, pulsa «Ver opciones» y revisa el paso actual.",
          // Navigation does not replace the saved prompt or its selection IDs.
          choices: [
            { id: "CONTINUAR", title: "Ver opciones", value: "resume" },
            { id: "INICIO", title: "Inicio", value: "home" },
          ],
        },
      ],
    };
  };
  const openIssue = (id: string) => {
    const owner = snapshot.orders.find((o) =>
      o.issues?.some((i) => i.id === id),
    );
    const issue = owner?.issues?.find((i) => i.id === id);
    return owner &&
      issue &&
      !issue.resolved_at &&
      !issue.responded_at &&
      (active(owner) || recoverablePayment(owner))
      ? { owner, issue }
      : undefined;
  };
  // Reconcile order prompts before greetings, callbacks or saved-prompt replay.
  const selectedOrder = currentOrder();
  if (
    ["order", "payment", "payer", "payer_choice", "correct_payer", "vehicle", "change", "issue_response"].includes(state) &&
    (!selectedOrder || (!active(selectedOrder) && !recoverablePayment(selectedOrder)))
  ) {
    state = "welcome";
    delete context.orderId;
    delete context.declarationId;
    delete context.issueId;
    delete context.prompt;
  }
  if (state === "issue_response" && (!context.issueId || !openIssue(context.issueId))) {
    delete context.issueId;
    delete context.prompt;
    state = selectedOrder && active(selectedOrder) ? "order" : "welcome";
  }
  // Disabling forms also converts saved prompts, so CONTINUAR and a direct
  // text answer never leave a customer waiting on an unavailable Flow.
  if (!configuredVehicleFlowId() && context.prompt?.vehicleForm) {
    if (state === "vehicle" && selectedOrder)
      askVehicle("arrival", "vehicle", selectedOrder.order_number);
    else if (state === "issue_response" && context.issueId) {
      const request = openIssue(context.issueId);
      if (request) askIssue(request.issue.kind, request.owner.order_number);
    } else delete context.prompt.vehicleForm;
  }
  // Refresh saved free-text prompts as well as newly generated ones, without
  // changing payer_choice buttons, selection IDs or unfinished order contents.
  if (context.prompt && state === "payer")
    context.prompt.text = `${payerPrompt}${selectedOrder ? `\n\n_Pedido #${displayOrderNumber(selectedOrder.order_number)}_` : ""}`;
  if (context.prompt && state === "correct_payer") context.prompt.text = payerCorrectionPrompt;
  if (context.prompt && state === "quantity") {
    context.prompt.text = quantityPrompt();
    if (!context.prompt.choices?.some((choice) => choice.value === "cancel_edit"))
      context.prompt.choices = [{ id: `cancel:${randomBytes(6).toString("hex")}`, value: "cancel_edit", title: "Cancelar" }];
  }
  if (context.prompt && state === "vehicle" && !configuredVehicleFlowId() && selectedOrder)
    askVehicle("arrival", "vehicle", selectedOrder.order_number);
  if (context.prompt && state === "issue_response" && !context.prompt.vehicleForm && context.issueId) {
    const request = openIssue(context.issueId);
    if (request) context.prompt.text = issueResponsePrompt(request.issue.kind, request.owner.order_number);
  }
  const inputText = words(input.text);
  let value = input.action
    ? context.prompt?.choices?.find((c) => c.id === input.text)?.value
    : undefined;
  // These existing commands are safe navigation even from an older nudge.
  if (input.action && ["CONTINUAR", "INICIO"].includes(input.text))
    value = input.text === "CONTINUAR" ? "resume" : "home";
  if (!input.action) {
    value = context.prompt?.choices?.find(
      (c, index) =>
        (state !== "quantity" && inputText === String(index + 1)) || words(c.title) === inputText,
    )?.value;
    const commands: Record<string, string> = {
      inicio: "home",
      menu: "menu",
      "ver menu": "menu",
      info: "info",
      informacion: "info",
      pedidos: "orders",
      "mis pedidos": "orders",
      "mi pedido": "orders",
      pedido: "new",
      repetir: "repeat",
      retomar: "bag",
      continuar: "resume",
      "ver opciones": "resume",
    };
    value = commands[inputText] ?? value;
    if (inputText === "cancelar" && context.editingIndex !== undefined && ["selection", "combo"].includes(state))
      value = "cancel_edit";
  }
  const cartToken = !input.action ? webCartReference(input.text) : null;
  const isWebReference =
    !input.action &&
    (cartToken !== null ||
      /^CHURRU:/i.test(input.text.trim()) ||
      /^Referencia:\s*CHURRU:/im.test(input.text));
  // Sending the web bag explicitly chooses its contents. Never cancel or mutate
  // an existing order, and never treat this reference as a payer/vehicle answer.
  if (isWebReference || value === "import_bag") {
    const reference =
      cartToken ??
      (value === "import_bag" ? context.pendingCartToken : undefined);
    if (!reference)
      return say(
        "La referencia del pedido no es válida. Puedes volver a la web o retomar tu bolsa aquí.",
        [
          ["bag", "Retomar pedido"],
          ["home", "Inicio"],
        ],
        "welcome",
      );
    let claimed: {
      items?: Item[];
      needs_revision?: boolean;
      order_id?: string;
      order_number?: number;
    };
    try {
      claimed = await rpc("bot_claim_cart", {
        p_phone: input.phone,
        p_token: reference,
      });
    } catch (error) {
      if (!(error instanceof RpcError)) throw error;
      delete context.pendingCartToken;
      return say(
        "La referencia venció o no está disponible. Vuelve a la web para continuar con tu bolsa o inicia un pedido aquí.",
        [
          ["new", "Nuevo pedido"],
          ["home", "Inicio"],
        ],
        "welcome",
      );
    }
    if (claimed.order_id) {
      const order = snapshot.orders.find((o) => o.id === claimed.order_id);
      if (order && (active(order) || recoverablePayment(order))) {
        selectOrder(order);
        return showOrder(order);
      }
      return say(
        `Esta referencia ya se utilizó para el pedido #${displayOrderNumber(claimed.order_number ?? 0)}. No se creará otro pedido.`,
        [
          ["orders", "Mis pedidos"],
          ["new", "Nuevo pedido"],
        ],
        "welcome",
      );
    }
    if (menu.business.status !== "open") return welcome();
    context.webCartToken = reference;
    context.items = claimed.items;
    context.source = "web";
    delete context.pendingCartToken;
    delete context.draft;
    delete context.editingIndex;
    delete context.itemIndex;
    delete context.orderId;
    delete context.declarationId;
    delete context.issueId;
    delete context.quote;
    if (claimed.needs_revision)
      return say(
        "⚠️ *Una opción de tu pedido cambió.*\nConservamos la selección. Edita el combo afectado antes de continuar.",
        [["edit", "Editar pedido"]],
        "review",
      );
    try {
      return await review();
    } catch (error) {
      if (!(error instanceof RpcError)) throw error;
      return say(
        "⚠️ *Tu pedido necesita una revisión.*\nAlgún producto, precio o selección cambió. Conservamos la bolsa para que puedas editarla.",
        [
          ["edit", "Editar pedido"],
          ["new", "Nuevo pedido"],
        ],
        "review",
      );
    }
  }
  let submittedVehicle: string | null = null;
  if (input.vehicleForm) {
    const expected = context.prompt?.vehicleForm;
    const request = context.issueId ? openIssue(context.issueId) : undefined;
    if (!expected || expected.token !== input.vehicleForm.flow_token ||
        (expected.mode === "arrival"
          ? state !== "vehicle"
          : state !== "issue_response" || request?.issue.kind !== expected.mode))
      return nudge();
    submittedVehicle = vehicleDescription(expected.mode, input.vehicleForm);
    if (!submittedVehicle) return { state, context, replies: [context.prompt!] };
  }
  // New vehicle prompts require structured fields. Existing saved text prompts
  // remain usable during rollout; payer and payment-search inputs are unchanged.
  if (!input.action && !value && context.prompt?.vehicleForm)
    return { state, context, replies: [context.prompt] };
  // A newly delivered request can be answered directly, without an extra click.
  // Do not reinterpret text after the customer has explicitly navigated elsewhere.
  if (!input.action && !value && state !== "issue_response") {
    const latest = snapshot.orders
      .flatMap((o) => (o.issues ?? []).map((issue) => ({ owner: o, issue })))
      .filter(
        ({ owner, issue }) =>
          !issue.responded_at &&
          !issue.resolved_at &&
          issue.notified_at &&
          (active(owner) || recoverablePayment(owner)) &&
          isTextIssue(issue.kind),
      )
      .sort(
        (a, b) =>
          Date.parse(b.issue.notified_at!) - Date.parse(a.issue.notified_at!),
      )[0];
    if (
      latest &&
      Date.parse(latest.issue.notified_at!) >
        Date.parse(snapshot.session.updated_at ?? "1970-01-01")
    ) {
      context.issueId = latest.issue.id;
      context.orderId = latest.owner.id;
      state = "issue_response";
      if (isVehicleIssue(latest.issue.kind))
        return askIssue(latest.issue.kind, latest.owner.order_number);
      context.prompt = { text: issueResponsePrompt(latest.issue.kind, latest.owner.order_number) };
    }
  }
  if (!input.action && /^(hola[!¡ .]*|hello|hi|buenas|buenos dias|buenas tardes|buenas noches|hey)$/.test(inputText))
    return nudge();
  const scoped = input.action ? input.text : value;
  if (scoped?.startsWith("rate:")) {
    const [, orderId, dimension, rawRating] = scoped.split(":");
    const order = snapshot.orders.find(
      (o) => o.id === orderId && o.status === "completed",
    );
    if (
      !order ||
      !["experience", "taste"].includes(dimension) ||
      !/^[1-5]$/.test(rawRating ?? "")
    )
      return say("Esta evaluación ya no está disponible.", [
        ["home", "Inicio"],
      ]);
    const result = await rpc<{ experience: number; taste: number | null }>(
      "bot_rate_order",
      {
        p_key: key("rating"),
        p_phone: input.phone,
        p_order: orderId,
        p_dimension: dimension,
        p_rating: Number(rawRating),
      },
    );
    return {
      state,
      context,
      replies: [
        result.taste == null
          ? feedbackPrompt(orderId, order.order_number, "taste")
          : {
              text: "🧡 ¡Gracias por calificarnos! Tu opinión nos ayuda a mejorar.",
            },
      ],
    };
  }
  if (scoped?.startsWith("issue:") || scoped?.startsWith("issue_paid:")) {
    const id = scoped.slice(scoped.indexOf(":") + 1);
    const request = openIssue(id);
    if (!request)
      return say(
        "Esta solicitud ya fue respondida o dejó de estar disponible.",
        [
          ["orders", "Ver pedido activo"],
          ["home", "Inicio"],
        ],
      );
    const { owner, issue } = request;
    selectOrder(owner);
    if (issue.kind === "underpayment" && scoped.startsWith("issue_paid:")) {
      await rpc("bot_respond_issue", {
        p_key: key("issue"),
        p_phone: input.phone,
        p_issue: id,
        p_response: "payment_sent",
      });
      delete context.issueId;
      return say(
        "🔎 Registramos tu aviso de pago del saldo. El equipo debe verificar el ingreso. *No vuelvas a transferir.*",
        [["orders", "Consultar estado"]],
        "order",
      );
    }
    if (issue.kind === "underpayment")
      return say(issue.public_message, [
        [`issue_paid:${id}`, "Ya pagué el saldo"],
        ["orders", "Ver pedido activo"],
      ]);
    if (!isTextIssue(issue.kind))
      return nudge();
    context.issueId = id;
    context.orderId = owner.id;
    return askIssue(issue.kind, owner.order_number);
  }
  if (state === "issue_response" && ((!input.action && !value) || submittedVehicle)) {
    const request = context.issueId ? openIssue(context.issueId) : undefined;
    if (!request) {
      delete context.issueId;
      return say(
        "Esta solicitud ya no está disponible.",
        [
          ["orders", "Ver pedido activo"],
          ["home", "Inicio"],
        ],
        "welcome",
      );
    }
    const max = request.issue.kind.startsWith("payer_")
      ? 120
      : request.issue.kind.startsWith("vehicle_")
        ? 200
        : 500;
    if (request.issue.kind === "payment_missing" && !validPaymentSearchResponse(input.text))
      return say(issueResponsePrompt(request.issue.kind, request.owner.order_number), [], "issue_response");
    const response = submittedVehicle ?? input.text.trim();
    if (response.length < 3 || response.length > max)
      return askIssue(request.issue.kind, request.owner.order_number);
    await rpc("bot_respond_issue", {
      p_key: key("issue"),
      p_phone: input.phone,
      p_issue: request.issue.id,
      p_response: response,
    });
    delete context.issueId;
    return say(
      issueAcknowledgement(request.issue.kind),
      [
        ["orders", "Ver pedido activo"],
        ...(context.items?.length || context.draft
          ? ([["bag", "Retomar pedido"]] as Option[])
          : []),
      ],
      "order",
    );
  }
  // Notification actions are scoped to an owned order, not the current chat prompt.
  if (input.action && input.text.startsWith("arrive:")) {
    const order = snapshot.orders.find(
      (o) => o.id === input.text.slice(7) && active(o),
    );
    if (order) return beginArrival(order);
  }
  if (value === "home") return welcome();
  // Old saved selectors must not replay order history after this flow changes.
  if (value === "resume" && state === "orders") value = "orders";
  if (value === "resume" && state === "selection" && context.draft &&
    context.prompt?.choices?.some((choice) => choice.value === "back" || (context.editingIndex !== undefined && choice.value === "cancel_edit")))
    return pick();
  if (value === "resume" && state === "combo" &&
    context.prompt?.choices?.some((choice) => choice.value === "cancel_edit" && choice.title !== "Cancelar"))
    return chooseCombo();
  if (value === "resume" && context.prompt)
    return { state, context, replies: [context.prompt] };
  if (value === "more")
    return say(
      "🧡 *Más opciones*\nElige qué necesitas consultar.",
      [
        ["menu", "Ver menú"],
        ["info", "Información"],
        ...(snapshot.last_order_items.length &&
        menu.business.status === "open" &&
        !snapshot.customer.blocked
          ? ([["repeat", "Repetir último"]] as Option[])
          : []),
        ["home", "Volver"],
      ],
      "welcome",
    );
  if (value === "menu") {
    const text = menu.combos
      .map(
        (c) =>
          `*${plain(c.name)} — desde ${c.min_price_cents == null ? "Precio sin configurar" : money(c.min_price_cents)}*${c.available ? "" : " · No disponible"}\n${c.groups
            .map(
              (g) =>
                `• ${plain(g.name)} (${g.quantity}): ${g.options
                  .map((o) => {
                    const product = menu.products.find(
                      (p) => p.id === o.product_id,
                    );
                    return product
                      ? `${plain(product.name)} (${o.unit_total_cents == null ? "Precio sin configurar" : money(o.unit_total_cents)})${product.available ? "" : " · agotado"}`
                      : null;
                  })
                  .filter(Boolean)
                  .join(", ")}`,
            )
            .join("\n")}`,
      )
      .join("\n\n");
    return say(
      `📋 *Nuestro menú*\n\n${text || "Todavía no hay combos publicados."}\n\n${statusText()}`,
      [
        ...(menu.business.status === "open" && !snapshot.customer.blocked
          ? ([
              [
                context.items?.length || context.draft ? "bag" : "new",
                context.items?.length || context.draft
                  ? "Retomar pedido"
                  : "Hacer pedido",
              ],
            ] as Option[])
          : []),
        ["home", "Inicio"],
      ],
      "welcome",
      posters.menu,
    );
  }
  if (value === "info") {
    const order = currentOrder();
    const hasOrder = order && (active(order) || recoverablePayment(order));
    const canOrder =
      menu.business.status === "open" && !snapshot.customer.blocked;
    const hours = businessHours(menu.hours);
    const contact = menu.business.content?.contact?.trim();
    const normalizeAddress = (text: string) =>
      words(text)
        .replace(/^(recogida|direccion|ubicacion)\s*:\s*/, "")
        .replace(/[^\p{L}\p{N}]/gu, "");
    const duplicateContact =
      contact &&
      normalizeAddress(contact) ===
        normalizeAddress(menu.business.pickup_instructions);
    const exceptions = menu.exceptions
      ?.map(
        (e) =>
          `• ${e.local_date}: ${e.closed ? "Cerrado" : `${e.opens_at?.slice(0, 5) ?? "Por confirmar"}–${e.closes_at?.slice(0, 5) ?? "Por confirmar"}`}${e.reason ? ` (${plain(e.reason)})` : ""}`,
      )
      .join("\n");
    return say(
      `ℹ️ *Información de ${plain(menu.business.name)}*\n\n📍 *Recogida*\n${menu.business.pickup_instructions || "Ubicación por confirmar con el equipo."}\n_Solo recogida, sin reparto a domicilio._\n\n🕒 *Horario* (hora local)\n${hours || "Consulta al equipo para confirmar el horario."}${exceptions ? `\n\n*Fechas especiales*\n${exceptions}` : ""}\n\n💳 *Pagos:* ${menu.payment_methods.map(label).join(" y ") || "No habilitados"}.${contact && !duplicateContact ? `\n\n📲 ${contact}` : ""}`,
      [
        ["policies", "Políticas y alérgenos"],
        [
          context.items?.length || context.draft
            ? "bag"
            : hasOrder
              ? "current"
              : canOrder
                ? "new"
                : "home",
          context.items?.length || context.draft
            ? "Retomar pedido"
            : hasOrder
              ? "Volver a mi pedido"
              : canOrder
                ? "Hacer pedido"
                : "Inicio",
        ],
      ],
      "information",
    );
  }
  if (value === "policies")
    return say(
      `ℹ️ *Antes de pedir*\n\n*Alérgenos*\n${menu.business.content?.allergen_notice || "Consulta al equipo sobre ingredientes y alérgenos antes de pedir. No podemos garantizar que un producto sea apto sin revisar tu caso."}\n\n*Cancelaciones y reembolsos*\n${menu.business.content?.cancellation_policy || "Consulta al equipo. Cancelar un pedido no significa que se haya emitido un reembolso."}`,
      [
        ...(menu.business.status === "open" && !snapshot.customer.blocked
          ? ([["new", "Hacer pedido"]] as Option[])
          : []),
        ["home", "Inicio"],
      ],
      "information",
    );
  if (value === "current") {
    const order = currentOrder();
    return order
      ? order.status === "awaiting_payment"
        ? payment(order)
        : showOrder(order)
      : welcome();
  }
  if (value === "orders" || (state === "orders" && !value)) {
    const orders = snapshot.orders.filter(active);
    if (orders.length === 1) {
      selectOrder(orders[0]);
      return orders[0].status === "awaiting_payment"
        ? payment(orders[0])
        : showOrder(orders[0]);
    }
    if (!orders.length) {
      const latePayment = snapshot.orders.find(recoverablePayment);
      if (latePayment) {
        selectOrder(latePayment);
        return showOrder(latePayment);
      }
    }
    return say(
      orders.length
        ? `📋 *Tus pedidos activos*\n\n${orders.map((o) => `• Pedido #${displayOrderNumber(o.order_number)} — ${money(o.total_cents)} · ${label(o.status)}`).join("\n")}\n\nElige el pedido que quieres consultar.`
        : `🧡 No tienes pedidos activos.${menu.business.status === "open" && !snapshot.customer.blocked ? `\nPuedes hacer un nuevo pedido${snapshot.last_order_items.length ? " o repetir el último que recibiste" : ""}.` : ""}`,
      [
        ...orders.map(
          (o) => [`order:${o.id}`, `Pedido #${displayOrderNumber(o.order_number)}`] as Option,
        ),
        ...(snapshot.last_order_items.length &&
        menu.business.status === "open" &&
        !snapshot.customer.blocked
          ? ([["repeat", "Repetir último"]] as Option[])
          : []),
        ...(menu.business.status === "open" && !snapshot.customer.blocked
          ? ([["new", "Hacer pedido"]] as Option[])
          : []),
        ["home", "Inicio"],
      ],
      "orders",
    );
  }
  if (state === "orders" && value?.startsWith("order:")) {
    const order = snapshot.orders.find(
      (o) => o.id === value!.slice(6) && active(o),
    );
    if (order) {
      selectOrder(order);
      return order.status === "awaiting_payment"
        ? payment(order)
        : showOrder(order);
    }
    return welcome();
  }
  if (
    state === "selection" &&
    context.draft &&
    value === "back"
  ) {
    const last = context.draft.selections.at(-1);
    delete context.quote;
    if (!last) return chooseCombo();
    if (--last.quantity === 0) context.draft.selections.pop();
    return pick();
  }
  if (value === "cancel_edit") {
    delete context.draft;
    delete context.editingIndex;
    delete context.itemIndex;
    delete context.quote;
    return context.items?.length ? review() : welcome();
  }
  if (
    [
      "new",
      "add",
      "repeat",
      "bag",
      "replace_bag",
      "replace_repeat",
    ].includes(value ?? "")
  ) {
    if (menu.business.status !== "open" || snapshot.customer.blocked)
      return welcome();
    if (value === "repeat" && !snapshot.last_order_items.length)
      return say(
        "🧡 Todavía no tienes un pedido entregado para repetir.\nPuedes crear tu primer pedido.",
        [
          ["new", "Hacer pedido"],
          ["home", "Inicio"],
        ],
        "welcome",
      );
    if (
      (value === "new" || value === "repeat") &&
      (context.items?.length || context.draft)
    )
      return say(
        "🛍️ *Tienes un pedido sin terminar.*\n¿Quieres conservarlo o reemplazar su contenido?\n_Esto no cancela pedidos que ya hayas confirmado._",
        [
          [
            value === "repeat" ? "replace_repeat" : "replace_bag",
            "Reemplazar bolsa",
          ],
          ["bag", "Conservar pedido"],
        ],
        "replace_bag",
      );
    if (value === "new" || value === "replace_bag") {
      context.items = [];
      context.source = "whatsapp";
      delete context.webCartToken;
      delete context.draft;
      delete context.editingIndex;
      delete context.orderId;
      delete context.declarationId;
    }
    if (
      comboCount(context.items ?? []) >= MAX_ORDER_COMBOS &&
      value === "add"
    )
      return say(orderLimitReachedMessage, [["bag", "Revisar pedido"], ["edit", "Editar pedido"]], "review");
    if (value === "add") {
      delete context.draft;
      delete context.editingIndex;
      delete context.itemIndex;
    }
    try {
      if (value === "repeat" || value === "replace_repeat") {
        context.items = structuredClone(snapshot.last_order_items);
        context.source = "whatsapp";
        delete context.webCartToken;
        delete context.draft;
        delete context.editingIndex;
        delete context.orderId;
        delete context.declarationId;
      }
      if (value === "bag" && context.draft) return await pick();
      if (["repeat", "replace_repeat", "bag"].includes(value ?? ""))
        return await review();
      return chooseCombo();
    } catch (error) {
      if (!(error instanceof RpcError)) throw error;
      return say(
        "⚠️ *Tu pedido necesita una revisión.*\nAlgún producto, precio o selección cambió. Conservamos la bolsa para que puedas editarla.",
        [
          ["edit", "Editar pedido"],
          ["new", "Nuevo pedido"],
        ],
        "review",
      );
    }
  }
  if (state === "combo" && value?.startsWith("combo:")) {
    const previous =
      context.editingIndex !== undefined
        ? context.items?.[context.editingIndex]
        : undefined;
    context.draft = {
      combo_id: value.slice(6),
      quantity: previous?.quantity ?? 1,
      selections: [],
    };
    return pick();
  }
  if (state === "selection" && value?.startsWith("product:") && context.draft) {
    const draft = context.draft;
    const combo = menu.combos.find((c) => c.id === draft.combo_id);
    const group =
      combo &&
      groups(combo).find(
        (g) =>
          draft.selections
            .filter((s) => s.group_id === g.id)
            .reduce((n, s) => n + s.quantity, 0) < g.quantity,
      );
    const id = value.slice(8);
    if (
      !group ||
      !group.options.some((o) => o.product_id === id) ||
      !menu.products.some((p) => p.id === id && p.available)
    )
      return pick();
    const previous = draft.selections.find(
      (s) => s.group_id === group.id && s.product_id === id,
    );
    if (previous && !group.allow_repeats) return pick();
    const last = draft.selections.at(-1);
    if (last?.group_id === group.id && last.product_id === id) last.quantity++;
    else
      draft.selections.push({
        group_id: group.id,
        product_id: id,
        quantity: 1,
      });
    return pick();
  }
  if (value === "edit")
    return say(
      "✏️ *Editar pedido*\nElige el combo que quieres cambiar.",
      [
        ...(context.items ?? []).map(
          (item, i) =>
            [
              `item:${i}`,
              `${i + 1}. ${menu.combos.find((c) => c.id === item.combo_id)?.name ?? "Combo"}`,
              `Cantidad: ${item.quantity}`,
            ] as Option,
        ),
        ["bag", "Volver al resumen"],
      ],
      "edit",
    );
  if (state === "edit" && value?.startsWith("item:")) {
    const index = Number(value.slice(5));
    const item = context.items?.[index];
    if (!Number.isInteger(index) || index < 0 || !item) return review();
    context.itemIndex = index;
    return itemSummary();
  }
  if (state === "item" && (value === "customize" || value === "remove_item"))
    return itemSummary(undefined, value);
  if (
    state === "item" &&
    value === "confirm_customize" &&
    context.itemIndex !== undefined &&
    context.items?.[context.itemIndex]
  ) {
    context.editingIndex = context.itemIndex;
    const item = context.items[context.itemIndex];
    context.draft = {
      combo_id: item.combo_id,
      quantity: item.quantity,
      selections: [],
    };
    return pick();
  }
  if (state === "item" && value === "quantity") {
    const current = context.items?.[context.itemIndex ?? -1];
    if (!current) return review();
    const maximum = lineQuantityLimit(context.items!, context.itemIndex!);
    if (maximum === 0 || (maximum === 1 && current.quantity === 1))
      return itemSummary(`Tu pedido ya alcanzó el máximo de ${MAX_ORDER_COMBOS} combos. Para aumentar esta cantidad, primero reduce o elimina otro combo.`);
    return say(
      quantityPrompt(),
      [["cancel_edit", "Cancelar"]],
      "quantity",
    );
  }
  if (
    state === "quantity" &&
    !input.action &&
    !value &&
    context.itemIndex !== undefined &&
    context.items?.[context.itemIndex]
  ) {
    const quantity = Number(input.text.trim());
    const maximum = lineQuantityLimit(context.items, context.itemIndex);
    const current = context.items[context.itemIndex];
    if (maximum === 0 || (maximum === 1 && current.quantity === 1))
      return itemSummary(`Tu pedido ya alcanzó el máximo de ${MAX_ORDER_COMBOS} combos. No cambiamos la cantidad. Para aumentarla, primero reduce o elimina otro combo.`);
    if (!/^\d+$/.test(input.text.trim()) || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > maximum) {
      const reason = /^\d+$/.test(input.text.trim()) && Number.isSafeInteger(quantity) && quantity > maximum
        ? `Con esa cantidad, tu pedido tendría ${comboCount(context.items) - current.quantity + quantity} combos y el máximo es ${MAX_ORDER_COMBOS}. No cambiamos tu pedido.`
        : "La cantidad debe ser un número entero mayor que cero. Para quitar este combo, pulsa «Cancelar» y elige «Eliminar combo».";
      return say(`${reason}\n\n${quantityPrompt()}`, [["cancel_edit", "Cancelar"]], "quantity");
    }
    context.items[context.itemIndex].quantity = quantity;
    return review();
  }
  if (state === "item" && value === "confirm_remove_item") {
    const index = context.itemIndex;
    if (index !== undefined && Number.isInteger(index) && index >= 0)
      context.items?.splice(index, 1);
    delete context.itemIndex;
    return review();
  }
  if (state === "review" && value === "checkout") {
    if (!validOrderQuantities(context.items ?? [])) return review();
    if (menu.business.status !== "open" || snapshot.customer.blocked)
      return welcome();
    await rpc("bot_record_funnel_event", {
      p_key: key("checkout"),
      p_kind: "checkout_started",
      p_source: context.source ?? "whatsapp",
      p_phone: input.phone,
    });
    return say(
      `*Elige cómo pagar* 💳\n\n${menu.payment_methods.includes("zelle") ? "🟣 *Te recomendamos Zelle.* Verificamos la transferencia antes de enviar tu pedido a cocina.\n" : ""}${menu.payment_methods.includes("cash") ? "💵 Efectivo: pagas al recoger.\n" : ""}\n_Al elegir se reservan los productos por un tiempo limitado._\n\n💰 *Total de tu pedido: ${money(context.quote!.total_cents)}*`,
      [...menu.payment_methods]
        .sort((a, b) => Number(b === "zelle") - Number(a === "zelle"))
        .map((method) => [`method:${method}`, label(method)] as Option),
      "method",
      menu.payment_methods.includes("zelle") &&
        menu.payment_methods.includes("cash")
        ? posters.payment
        : undefined,
    );
  }
  if (
    state === "method" &&
    value?.startsWith("method:") &&
    context.items?.length &&
    context.quote
  ) {
    if (!menu.payment_methods.includes(value.slice(7)))
      return say(
        "Ese método ya no está disponible. Revisa tu pedido antes de continuar.",
        [["bag", "Revisar pedido"]],
        "welcome",
      );
    if (!validOrderQuantities(context.items)) return review();
    const orderArgs = {
      p_key: key("order"),
      p_phone: input.phone,
      p_items: json(context.items),
      p_quote_fingerprint: context.quote.fingerprint,
      p_payment_method: value.slice(7),
      p_tracking_token: token,
    };
    const result = context.webCartToken
      ? await rpc<{ order_id: string }>("bot_checkout_cart", { ...orderArgs, p_cart_token: context.webCartToken })
      : await rpc<{ order_id: string }>("bot_create_order", { ...orderArgs, p_source: context.source ?? "whatsapp" });
    context.orderId = result.order_id;
    context.items = [];
    delete context.quote;
    delete context.declarationId;
    const updated = await rpc<Snapshot>("bot_customer_context", {
      p_phone: input.phone,
    });
    const order = updated.orders.find((o) => o.id === result.order_id)!;
    selectOrder(order);
    return payment(order);
  }
  const order = currentOrder();
  if (order && value === "payment" && state === "order") return payment(order);
  if (order && value === "change" && state === "payment") {
    if (order.status !== "awaiting_payment") return showOrder(order);
    return say(
      "💳 *Cambiar método de pago*\nSolo continúa si *todavía no has transferido*.\nSi ya pagaste, vuelve a las instrucciones y pulsa «Ya realicé el pago».",
      [
        ...menu.payment_methods
          .filter((m) => m !== order.payment_method)
          .map((m) => [`change:${m}`, label(m)] as Option),
        ["current", "Volver a mi pedido"],
      ],
      "change",
    );
  }
  if (order && state === "change" && value?.startsWith("change:")) {
    if (!menu.payment_methods.includes(value.slice(7))) return payment(order);
    await rpc("bot_change_payment_method", {
      p_key: key("method"),
      p_phone: input.phone,
      p_order: order.id,
      p_method: value.slice(7),
    });
    const updated = await rpc<Snapshot>("bot_customer_context", {
      p_phone: input.phone,
    });
    return payment(updated.orders.find((o) => o.id === order.id)!);
  }
  if (order && state === "payment" && value === "cash_confirm") {
    await rpc("bot_confirm_cash", {
      p_key: key("cash"),
      p_phone: input.phone,
      p_order: order.id,
    });
    // The confirmed outbox notice owns acknowledgement; do not send it twice.
    delete context.prompt;
    return { state: "order", context, replies: [] };
  }
  if (
    order &&
    ["payment", "order"].includes(state) &&
    value === "paid" &&
    order.payment_method === "zelle" &&
    ["awaiting_payment", "expired"].includes(order.status)
  ) {
    const payer =
      snapshot.customer.last_payment_method === "zelle" &&
      snapshot.customer.last_verified_payer;
    return payer
      ? say(
          `*Confirma la cuenta de origen* 👤\n\n¿Realizaste esta transferencia desde la cuenta de *${plain(payer)}*?\nConfirma únicamente después de transferir.\n\n_Pedido #${displayOrderNumber(order.order_number)}_`,
          [
            ["same_payer", "Sí, misma cuenta"],
            ["other_payer", "Otra cuenta"],
          ],
          "payer_choice",
        )
      : say(`${payerPrompt}\n\n_Pedido #${displayOrderNumber(order.order_number)}_`, [], "payer");
  }
  if (order && state === "payer_choice" && value === "other_payer")
    return say(
      `${payerPrompt}\n\n_Pedido #${displayOrderNumber(order.order_number)}_`,
      [],
      "payer",
    );
  if (
    order &&
    ((state === "payer" && !input.action && !value) ||
      (state === "payer_choice" && value === "same_payer"))
  ) {
    const payer =
      value === "same_payer"
        ? snapshot.customer.last_verified_payer!
        : input.text.trim();
    if (payer.length < 3 || payer.length > 120)
      return say(
        `${payerPrompt}\n_Usa entre 3 y 120 caracteres._`,
        [],
        "payer",
      );
    const declaration = await rpc<{ declaration_id: string; late: boolean }>(
      "bot_declare_zelle",
      {
        p_key: key("declare"),
        p_phone: input.phone,
        p_order: order.id,
        p_payer_name: payer,
        p_amount_cents: order.total_cents,
      },
    );
    context.declarationId = declaration.declaration_id;
    return say(
      `🔎 *Estamos revisando tu transferencia*\n\nPedido *#${displayOrderNumber(order.order_number)}*\nTitular: *${plain(payer)}*\n\n${declaration.late ? "El pago fue declarado después del vencimiento. El equipo debe revisar el ingreso y la disponibilidad antes de aceptar el pedido." : "El equipo verificará el ingreso en el banco antes de enviar tu pedido a cocina."}\n\n*NO vuelvas a transferir.*`,
      [["correct", "Corregir titular"]],
      "order",
    );
  }
  if (state === "order" && value === "correct" && context.declarationId) {
    const request = currentOrder()?.issues?.find((issue) =>
      ["payer_request", "payer_mismatch"].includes(issue.kind) && openIssue(issue.id));
    if (request) {
      context.issueId = request.id;
      return say(issueResponsePrompt(request.kind, currentOrder()!.order_number), [], "issue_response");
    }
    return say(
      payerCorrectionPrompt,
      [],
      "correct_payer",
    );
  }
  if (
    state === "correct_payer" &&
    !input.action &&
    !value &&
    context.declarationId
  ) {
    if (input.text.trim().length < 3 || input.text.trim().length > 120)
      return say(
        `${payerCorrectionPrompt}\n_Usa entre 3 y 120 caracteres._`,
        [],
        "correct_payer",
      );
    await rpc("bot_correct_payer", {
      p_key: key("correct"),
      p_phone: input.phone,
      p_declaration: context.declarationId,
      p_name: input.text.trim(),
    });
    return say(
      issueAcknowledgement("payer_request"),
      [["orders", "Consultar estado"]],
      "order",
    );
  }
  if (order && state === "order" && value === "arrive")
    return beginArrival(order);
  if (order && state === "vehicle" && ((!input.action && !value) || submittedVehicle)) {
    if (!readyForArrival(order))
      return order.arrived_at ? beginArrival(order) : showOrder(order);
    const vehicle = submittedVehicle ?? input.text.trim();
    if (vehicle.length < 3 || vehicle.length > 200)
      return say(
        "🚗 Escribe solo la marca, el modelo y el color, en un mensaje (3–200 caracteres).\n_Ejemplo: Toyota Corolla blanco._",
        [],
        "vehicle",
      );
    await rpc("bot_arrive", {
      p_key: key("arrive"),
      p_phone: input.phone,
      p_order: order.id,
      p_vehicle: vehicle,
    });
    return say(
      defaults.customer_arrived,
      [],
      "order",
    );
  }
  return nudge();
}
