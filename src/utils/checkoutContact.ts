export type ContactMode = "existing" | "edit";

export type CheckoutContact = {
  hint: string | null;
  mode: ContactMode;
};

export type CheckoutContacts = Record<"email" | "telefono", CheckoutContact>;

export function emptyCheckoutCustomer() {
  return {
    name: "", firstName: "", lastName: "", email: "", phone: "",
    street: "", number: "", city: "", postalCode: "", addressWithoutNumber: false,
    googleMapsUrl: "",
    billingStreet: "", billingNumber: "", billingCity: "", billingPostalCode: "",
  };
}

export function contactAfterLookup(hint: string | null, value = ""): CheckoutContact {
  const cleanHint = hint?.trim() || null;
  return { hint: cleanHint, mode: cleanHint && !value ? "existing" : "edit" };
}

export function emptyCheckoutContacts(): CheckoutContacts {
  return { email: contactAfterLookup(null), telefono: contactAfterLookup(null) };
}

export function isCompleteContact(field: "email" | "telefono", value: string): boolean {
  const clean = value.trim();
  if (clean.includes("*")) return false;
  return field === "email"
    ? clean.length <= 256 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)
    : /^[1-9]\d{9}$/.test(clean);
}

export function buildOrderContact(contacts: CheckoutContacts, email: string, phone: string) {
  const choice = (field: "email" | "telefono", value: string) => {
    const contact = contacts[field];
    if (contact.mode === "existing" && contact.hint) {
      return { usarExistente: true } as const;
    }
    if (contact.mode !== "edit" || !isCompleteContact(field, value)) return null;
    return { usarExistente: false, valor: value.trim() } as const;
  };
  const emailChoice = choice("email", email);
  const phoneChoice = choice("telefono", phone);
  return emailChoice && phoneChoice ? { email: emailChoice, telefono: phoneChoice } : null;
}

// A 400 has no structured contact code: only reopen contacts named in its message.
export function rejectedExistingContacts(status: number, message: unknown, contacts: CheckoutContacts) {
  if (status !== 400) return [];
  const text = (Array.isArray(message) ? message.join(" ") : String(message ?? ""))
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return (["email", "telefono"] as const).filter((field) =>
    contacts[field].mode === "existing" &&
    (text.includes(field) || text.includes("contacto"))
  );
}
