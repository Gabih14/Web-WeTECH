export type OriginalCheckoutAddress = {
  street: string;
  number: string;
  city: string;
  postalCode: string;
  addressWithoutNumber: boolean;
};

export type OrderAddressPayload = {
  calle: string;
  ciudad: string;
  region: string;
  pais: string;
  codigo_postal: string;
  direccion: string;
  direccion_link?: string;
  billing_address: {
    street: string;
    number: string;
    city: string;
    region: string;
    country: string;
    postal_code: string;
  };
};

export const normalizeMapsUrl = (value?: string | null): string | null => {
  if (!value) return null;

  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
};

export const buildOrderAddressPayload = ({
  originalAddress,
  googleFormattedAddress,
  googleMapsUrl,
  region = "Mendoza",
  country = "AR",
}: {
  originalAddress: OriginalCheckoutAddress;
  googleFormattedAddress: string | null;
  googleMapsUrl?: string | null;
  region?: string;
  country?: string;
}): OrderAddressPayload => {
  const payload: OrderAddressPayload = {
    calle: originalAddress.street,
    ciudad: originalAddress.city,
    region,
    pais: country,
    codigo_postal: originalAddress.postalCode,
    direccion: googleFormattedAddress || "",
    billing_address: {
      street: originalAddress.street,
      number: originalAddress.addressWithoutNumber
        ? ""
        : originalAddress.number,
      city: originalAddress.city,
      region,
      country,
      postal_code: originalAddress.postalCode,
    },
  };

  const direccionLink = normalizeMapsUrl(googleMapsUrl);
  if (direccionLink) {
    payload.direccion_link = direccionLink;
  }

  return payload;
};
