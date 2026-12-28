export const TRANSFER_ACCOUNT = {
  alias: "WEICBC",
  cbu: "0150516002000111877146",
  bank: "ICBC",
  holder: "HELLO SRL",
} as const;

const WHATSAPP_NUMBER = "5492615987988";
export const whatsAppUrl = (message: string) =>
  `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
