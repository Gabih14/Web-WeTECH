export interface Product {
  wgCatalog?: import('./utils/wgCatalog').WgProduct['lecturaWg'] & { variantes: import('./utils/wgCatalog').WgVariant[] };
  id: string;
  slug?: string;
  name: string;
  description: string;
  observaciones?: string;
  image: string; // Imagen principal (primera del array)
  images?: string[]; // Array de todas las imágenes
  brand?: string;
  line?: string;
  material?: string;
  grupoWeb?: string;
  materialClassifications?: {
    material: string;
    submaterial: string | null;
    grupoWebValues?: string[];
  }[];
  foodSafe?: boolean;
  origin?: string;
  category: string;
  subcategory?: string;
  difficultyLevel?: string;
  weights?: {
    weight: number;
    pesoKg?: number | null;
    price: number;
    retailPrice?: number;
    wholesalePrice?: number;
    invoicePrice?: number;
    promotionalPrice?: number;
  }[];
  price?: number;
  retailPrice?: number;
  wholesalePriceFrom?: number;
  wholesaleMinimumPurchaseKg?: number;
  isWholesaleCatalog?: boolean;
  invoicePrice?: number;
  discountQuantity?: { [quantity: number]: number };
  promotionalPrice?: number;
  parentItemId?: string | null;
  itemId?: string;
  colors?: {
    name: string;
    hex: string;
    colorGroup?: ColorGroup;
    stock: { [weight: string]: number };
    prices?: { [weight: string]: number };
    retailPrices?: { [weight: string]: number };
    wholesalePrices?: { [weight: string]: number | undefined };
    invoicePrices?: { [weight: string]: number };
    promotionalPrices?: { [weight: string]: number };
    itemIds?: { [weight: string]: string };
    imagesByWeight?: { [weight: string]: string };
    images?: string[]; // Imágenes específicas por color
    itemId?: string; // ID original del ítem para este color (variante)
  }[];
  stock?: number;
}

export type Category = {
  name: string;
  id: string;
  subcategories?: { name: string; id: string }[];
};

export interface CartItem {
  product: Product;
  color: string;
  weight: number;
  quantity: number;
}

export interface CartContextType {
  items: CartItem[];
  addToCart: (
    product: Product,
    color: string,
    weight: number,
    quantity: number,
    ignoreStock?: boolean
  ) => void;
  removeFromCart: (productId: string, color: string, weight: number) => void;
  removeOutOfStockItems: () => void;
  updateQuantity: (
    productId: string,
    quantity: number,
    color: string,
    weight: number
  ) => void;
  clearCart: () => void;
  syncCartWithProducts: (products: Product[]) => {
    removedItems: CartItem[];
    updatedItems: CartItem[];
    hasChanges: boolean;
  };
  total: number;
}

export interface ShippingCost {
  distances: [InitialDistance: number, FinalDistance: number];
  cost: number;
}

export interface ShippingQuote {
  distanciaEnvio: number;
  provinciaEnvio: string;
  departamentoEnvio: string;
  addressFingerprint: string;
  itemId: string;
  costoTotal: number;
  /** Solo WG: lo que resolvio el servidor. El importe ya incluye el envio gratis. */
  wg?: {
    pin: { latitud: number; longitud: number };
    gratis: boolean;
    /** Departamento del punto en el mapa; vacio si no se pudo determinar. */
    departamento: string;
  };
}

export type CouponApplicableCategory =
  | "filamento"
  | "impresora"
  | "repuesto";

export interface Coupon {
  code: string;
  porcentajeDescuento: number;
  porcentajeDescuentoTarjeta?: number;
  porcentajeDescuentoTransferencia?: number;
  activo: boolean;
  fechaDesde: Date | null;
  fechaHasta: Date | null;
  descripcion?: string;
  categoriaAplicable?: CouponApplicableCategory | null;
}

export interface Colors {
  id?: number;
  name: string;
  hex: string;
  colorGroupId?: number | null;
  colorGroup?: ColorGroup;
}

export interface ColorGroup {
  id: number;
  name: string;
  hex: string | null;
  sortOrder: number;
}
