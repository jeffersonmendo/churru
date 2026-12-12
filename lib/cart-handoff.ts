const tokenPattern = /^[A-Za-z0-9_-]{43,128}$/;

/** The reference is a bearer, not an order number or proof of payment. */
export function webCartMessage(token: string) {
  if (!tokenPattern.test(token)) throw new Error("Invalid cart reference");
  return `Hola, Churru 🧡\nYa armé mi bolsa en la web y quiero continuar con el pago.\n\nReferencia: CHURRU:${token}`;
}

/** Keep older links working and allow customers to edit the greeting. */
export function webCartReference(message: string): string | null {
  const text = message.trim();
  const legacy = text.match(
    /^(?:CHURRU:|Continuar\s+)([A-Za-z0-9_-]{43,128})$/i,
  );
  if (legacy) return legacy[1];
  const references = [
    ...text.matchAll(/^Referencia:\s*CHURRU:([A-Za-z0-9_-]{43,128})\s*$/gim),
  ];
  return references.length === 1 ? references[0][1] : null;
}
