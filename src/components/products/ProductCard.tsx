import { getComplementDiscountPercentage, getComplementQuantityTier, getMateComboComponent, isComplement } from "../../utils/complementDiscounts";
import { useState, useRef, useEffect, useCallback } from "react";
import { Product } from "../../types";
import { Bell, ChevronDown, ShoppingCart, Check, Zap } from "lucide-react";
import { useCart } from "../../context/CartContext";
import { formatKg } from "../../utils/wholesalePricing";
import { Link, useLocation } from "react-router-dom";
import {
  shouldApplyDiscount,
  calculateDiscountedPriceForProduct,
  getEffectiveQuantityForProductDiscount,
  getDiscountPercentageForProduct,
  getEligibleQuantityDiscountCartQuantity,
  getNextDiscountLevelForProduct,
} from "../../utils/discounts";
import { useAddToCartFeedback } from "../../hooks/useAddToCartFeedback";
import {
  getColorForWeight,
  getDefaultProductWeight,
  hasPurchasableStockInOtherColor,
  getPurchaseState,
  getVariantStock,
} from "../../utils/cartPurchase";
import { getVariantImage, getVariantItemId, getVariantPrice, getVariantRetailPrice } from "../../utils/pricing";
import { formatPrice } from "../../utils/money";
import { calculateCheckoutLinePricing } from "../../utils/checkoutPricing";
import { ColorSwatch } from "./ColorSwatch";
import { StockWaitRequestModal } from "./StockWaitRequestModal";
import { getWgAvailabilityLabel, usesWgSkuPicker } from "../../utils/wgCatalog";
import { WgCatalogPurchaseAction } from "./WgCatalogPurchaseAction";

interface ProductCardProps {
  product: Product;
  selectedColorGroupId?: number | null;
}

const QUANTITY_OPTIONS = [1, 5, 10, 50];

export function ProductCard({
  product,
  selectedColorGroupId = null,
}: ProductCardProps) {
  const { addToCart, items } = useCart();
  const location = useLocation();
  const { justAdded, triggerAddedFeedback } = useAddToCartFeedback();

  const isFilament = product.category === "FILAMENTO 3D";

  // ── Helpers ──────────────────────────────────────────────────────────────
  const selectedStock = useCallback(
    (color: string, weight: number) => getVariantStock(product, color, weight),
    [product]
  );

  const getFirstColorForGroup = useCallback(
    (colorGroupId: number | null, weight: number | null, preferredColor: string | null = null) =>
      getColorForWeight(product, weight, preferredColor, colorGroupId),
    [product]
  );

  // ── State ─────────────────────────────────────────────────────────────────
  const [selectedColor, setSelectedColor] = useState<string | null>(() => {
    return getFirstColorForGroup(
      selectedColorGroupId,
      getDefaultProductWeight(product)
    );
  });
  const [selectedWeight, setSelectedWeight] = useState<number | null>(
    getDefaultProductWeight(product)
  );
  const [quantity, setQuantity] = useState(1);
  const [isColorMenuOpen, setIsColorMenuOpen] = useState(false);
  const [isStockWaitOpen, setIsStockWaitOpen] = useState(false);
  const [currentPrice, setCurrentPrice] = useState<number | undefined>(() => getVariantPrice(product, selectedColor, selectedWeight, true));
  const retailPrice = getVariantRetailPrice(product, selectedColor, selectedWeight);
  const [currentPromotionalPrice, setCurrentPromotionalPrice] = useState<number | undefined>(
    isFilament ? product.promotionalPrice : undefined
  );

  const dropdownRef = useRef<HTMLDivElement>(null);
  const eligibleQuantityDiscountCartQuantity =
    getEligibleQuantityDiscountCartQuantity(items);
  const previewEligibleQuantityDiscountCartQuantity =
    eligibleQuantityDiscountCartQuantity + quantity;
  const effectiveDiscountQuantity = getEffectiveQuantityForProductDiscount(
    product,
    quantity,
    selectedWeight ?? undefined,
    previewEligibleQuantityDiscountCartQuantity
  );
  const effectiveCartDiscountQuantity = getEffectiveQuantityForProductDiscount(
    product,
    0,
    selectedWeight ?? undefined,
    eligibleQuantityDiscountCartQuantity
  );

  // ── Derived values ────────────────────────────────────────────────────────
  const { availableStock, cartQuantity, canAddToCart, isOverStock } = getPurchaseState({
    product,
    items,
    selectedColor,
    selectedWeight,
    quantity,
  });

  const canAdd = availableStock > 0;
  const hasStockInOtherColor = hasPurchasableStockInOtherColor(
    product,
    selectedColor,
    selectedWeight
  );

  const stockStatus =
    availableStock === 0
      ? {
          label: getWgAvailabilityLabel(product) ?? (hasStockInOtherColor ? "Sin stock en este color" : "Sin stock"),
          color: "text-red-500",
        }
      : { label: "En stock", color: "text-emerald-600" };

  // ── Effects ───────────────────────────────────────────────────────────────
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node))
        setIsColorMenuOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    if (usesWgSkuPicker(product)) {
      setCurrentPrice(product.isWholesaleCatalog ? product.wholesalePriceFrom : product.price);
      setCurrentPromotionalPrice(undefined);
      return;
    }
    if (isComplement({ id: product.id, grupo: product.category })) {
      setCurrentPrice(getVariantPrice(product, selectedColor, selectedWeight));
      const itemId = getVariantItemId(product, selectedColor, selectedWeight);
      const percentage = getComplementDiscountPercentage({
        id: itemId,
        grupo: product.category,
        idPadre: product.parentItemId,
      }, quantity);
      setCurrentPromotionalPrice(percentage
        ? calculateCheckoutLinePricing(getVariantPrice(product, selectedColor, selectedWeight) ?? 0, quantity, percentage).precioUnitarioNeto
        : undefined);
    } else if (shouldApplyDiscount(product)) {
      const base =
        getVariantPrice(product, selectedColor, selectedWeight, true) ?? 0;

      setCurrentPrice(base);
      setCurrentPromotionalPrice(
        calculateDiscountedPriceForProduct(
          product,
          base,
          quantity,
          selectedWeight ?? 0,
          effectiveDiscountQuantity
        )
      );
    } else {
      const weightPrice =
        getVariantPrice(product, selectedColor, selectedWeight, true);
      setCurrentPrice(weightPrice ?? product.price);
      setCurrentPromotionalPrice(undefined);
    }
  }, [selectedWeight, selectedColor, quantity, product, effectiveDiscountQuantity]);

  useEffect(() => {
    setSelectedColor((currentColor) =>
      getFirstColorForGroup(selectedColorGroupId, selectedWeight, currentColor)
    );
  }, [getFirstColorForGroup, selectedColorGroupId, selectedWeight]);

  // ── Handlers ──────────────────────────────────────────────────────────────
  const handleAddToCart = () => {
    if (selectedColor && selectedWeight !== null && canAdd && !isOverStock) {
      addToCart(product, selectedColor, selectedWeight, quantity);
      triggerAddedFeedback();
    } else if (!product.colors && !product.weights && canAdd && !isOverStock) {
      addToCart(product, "", 0, quantity);
      triggerAddedFeedback();
    }
  };

  const sortedColors = product.colors
    ? [...product.colors].sort((a, b) => {
        const wa = selectedStock(a.name, selectedWeight ?? getDefaultProductWeight(product) ?? 0);
        const wb = selectedStock(b.name, selectedWeight ?? getDefaultProductWeight(product) ?? 0);
        if (wa > 0 && wb === 0) return -1;
        if (wa === 0 && wb > 0) return 1;
        return a.name.localeCompare(b.name);
      })
    : [];

  const applyDiscount = (shouldApplyDiscount(product) || isComplement({ id: product.id, grupo: product.category })) && !!currentPromotionalPrice;
  const nextLevel = applyDiscount
    ? getNextDiscountLevelForProduct(product, effectiveCartDiscountQuantity, selectedWeight ?? undefined)
    : null;
  const from = `${location.pathname}${location.search}`;
  const selectedColorData = selectedColor
    ? product.colors?.find((color) => color.name === selectedColor)
    : undefined;
  const displayImage = getVariantImage(product, selectedColor, selectedWeight);
  const selectedItemId = getVariantItemId(product, selectedColor, selectedWeight);
  const complementPercentage = getComplementDiscountPercentage({ id: selectedItemId, grupo: product.category, idPadre: product.parentItemId }, quantity);
  const complementQuantityTier = getComplementQuantityTier({
    id: selectedItemId,
    grupo: product.category,
    idPadre: product.parentItemId,
  });
  const complementQuantityTierPrice = complementQuantityTier
    ? calculateCheckoutLinePricing(
        currentPrice ?? 0,
        complementQuantityTier.quantity,
        complementQuantityTier.percentage
      ).precioUnitarioNeto
    : null;
  const mateComboComponent = getMateComboComponent({
    id: selectedItemId,
    grupo: product.category,
    idPadre: product.parentItemId,
  });
  const productPath = `/product/${encodeURIComponent(product.slug || product.id)}`;
  const canRequestStockNotice =
    product.wgCatalog === undefined && availableStock === 0 &&
    (!product.colors || !!selectedColor) &&
    (!product.weights || selectedWeight !== null);

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <article className="group relative bg-white rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition-all duration-300 flex flex-col overflow-visible">
      {/* Discount badge */}
      {applyDiscount && (
        <div className="absolute top-3 left-3 z-10 flex items-center gap-1 bg-black text-white text-[10px] font-semibold px-2 py-1 rounded-full tracking-wide">
          <Zap className="w-2.5 h-2.5 fill-yellow-400 text-yellow-400" />
          -{isComplement({ id: product.id, grupo: product.category })
            ? `${complementPercentage.toLocaleString("es-AR")}%`
            : getDiscountPercentageForProduct(
                product,
                quantity,
                selectedWeight ?? undefined,
                effectiveDiscountQuantity
              )}
        </div>
      )}

      {/* Image */}
      <Link
        to={productPath}
        state={{ from }}
        className="relative block aspect-square overflow-hidden rounded-t-2xl bg-gray-50"
      >
        <img
          src={displayImage}
          alt={product.name}
          loading="lazy"
          className="w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-500 ease-out"
          onError={(event) => {
            event.currentTarget.src = product.image;
          }}
        />
        {mateComboComponent && (
          <span className="absolute right-3 top-3 z-10 rounded-full bg-yellow-400 px-2 py-1 text-[10px] font-bold text-gray-950 shadow-sm">
            Tiene combo
          </span>
        )}
        {isFilament && product.line?.trim() && (
          <span className="absolute bottom-3 right-3 z-10 rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-900 shadow-sm" aria-label={`Línea ${product.line.trim()}`}>
            {product.line.trim()}
          </span>
        )}
      </Link>

      {/* Body */}
      <div className="flex flex-col flex-grow p-3 sm:p-4 gap-3">

        {/* Name + stock — min-h para alinear cards vecinos */}
        <div className="min-h-[3.5rem]">
          <Link to={productPath} state={{ from }}>
            <h3 className="text-sm font-semibold text-gray-900 line-clamp-2 leading-snug hover:text-yellow-500 transition-colors">
              {product.name}
            </h3>
          </Link>
          <p className={`mt-0.5 text-[11px] font-medium ${stockStatus.color}`}>
            {stockStatus.label}
          </p>
          {import.meta.env.DEV && (
            <span className="mt-1 inline-block rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[10px] text-gray-500">
              ID: {selectedItemId}
            </span>
          )}
        </div>

        {/* Color selector */}
        {product.colors && (
          <div className="relative" ref={dropdownRef}>
            <button
              onClick={() => setIsColorMenuOpen((v) => !v)}
              className="w-full flex items-center justify-between px-3 py-2 text-xs border border-gray-200 rounded-xl bg-white hover:border-gray-400 transition-colors"
            >
              <span className="flex items-center gap-2 truncate">
                {selectedColorData && (
                  <ColorSwatch
                    hex={selectedColorData.hex}
                    colorGroup={selectedColorData.colorGroup}
                    className="w-3.5 h-3.5 border-gray-200 flex-shrink-0"
                  />
                )}
                <span className="truncate text-gray-700">{selectedColor ?? "Seleccionar color"}</span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-gray-400 flex-shrink-0 transition-transform duration-200 ${
                  isColorMenuOpen ? "rotate-180" : ""
                }`}
              />
            </button>

            {isColorMenuOpen && (
              <div className="absolute z-50 left-0 right-0 mt-1.5 bg-white border border-gray-100 rounded-xl shadow-xl max-h-44 overflow-y-auto">
                {sortedColors.map((color) => {
                  const stock = selectedStock(
                    color.name,
                    selectedWeight ?? getDefaultProductWeight(product) ?? 0
                  );
                  const isColorDisabled = stock === 0;
                  return (
                    <button
                      key={color.name}
                      onClick={() => {
                        setSelectedColor(color.name);
                        setIsColorMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-2 px-3 py-2 text-xs hover:bg-gray-50 transition-colors ${
                        isColorDisabled ? "opacity-40" : ""
                      } ${selectedColor === color.name ? "bg-gray-50 font-medium" : ""}`}
                    >
                      <ColorSwatch
                        hex={color.hex}
                        colorGroup={color.colorGroup}
                        className="w-3.5 h-3.5 border-gray-200 flex-shrink-0"
                      />
                      <span className="truncate text-gray-700">{color.name}</span>
                      {isColorDisabled && (
                        <span className="ml-auto text-gray-400">Sin stock</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {product.isWholesaleCatalog && retailPrice !== undefined && currentPrice !== retailPrice && (
          <p className="text-xs text-gray-500">Minorista: <span className="line-through">${formatPrice(retailPrice)}</span></p>
        )}

        {product.isWholesaleCatalog && isFilament && (product.wholesaleMinimumPurchaseKg ?? 0) > 0 && (
          <p className="text-xs font-medium text-amber-700">
            Precio mayorista desde {formatKg(product.wholesaleMinimumPurchaseKg!)} kg de filamentos por compra. Por debajo del mínimo se aplica el precio minorista.
          </p>
        )}

        {/* Weight selector */}
        {product.weights?.some((w) => w.weight > 0) && (
          <div className="flex flex-wrap gap-1.5">
            {product.weights.map((w) => {
              const hasStockForSelectedColor =
                availableStock === 0 &&
                !!selectedColor &&
                getVariantStock(product, selectedColor, w.weight) > 0;

              return (
                <button
                  key={w.weight}
                  onClick={() => setSelectedWeight(w.weight)}
                  className={`relative px-2.5 py-1 text-xs rounded-lg border font-medium transition-all duration-150 ${
                    selectedWeight === w.weight
                      ? "bg-gray-900 text-white border-gray-900"
                      : "bg-white text-gray-600 border-gray-200 hover:border-gray-400"
                  }`}
                >
                  {hasStockForSelectedColor && (
                    <span
                      className="absolute -right-1.5 -top-2 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[10px] font-black text-black"
                      title="Hay stock de este color en este peso"
                      aria-label="Hay stock de este color en este peso"
                    >
                      !
                    </span>
                  )}
                  {w.weight}kg
                </button>
              );
            })}
          </div>
        )}

        {/* Price — altura fija para alinear con/sin descuento */}
        <div className="min-h-[3rem]">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-base font-bold text-gray-900 whitespace-nowrap">
              ${formatPrice(applyDiscount ? currentPromotionalPrice! : currentPrice!)}
            </span>
            {applyDiscount && (
              <span className="text-xs text-gray-400 line-through whitespace-nowrap">
                ${formatPrice(currentPrice!)}
              </span>
            )}
          </div>
          {/* Siempre ocupa la misma altura, con o sin mensaje */}
          <p className="text-[11px] text-amber-600 font-medium leading-tight min-h-[1rem] mt-0.5">
            {complementQuantityTier
              ? `${complementQuantityTier.quantity}+ unidades → $${formatPrice(complementQuantityTierPrice ?? 0)} c/u por transferencia`
              : applyDiscount && nextLevel
              ? `Comprá ${nextLevel.quantity - effectiveCartDiscountQuantity} más → ${nextLevel.discount} off`
              : ""}
          </p>
        </div>

        {/* Quantity + Add to cart */}
        <div className="mt-auto space-y-2">
          {canAdd && product.colors && product.weights && (
            <div className="flex flex-col gap-1">
              <span className="text-[11px] text-gray-400">Cantidad</span>
              <div className="grid grid-cols-4 gap-1">
                {QUANTITY_OPTIONS.map((qty) => {
                  const disabled = qty + cartQuantity > availableStock;
                  return (
                    <button
                      key={qty}
                      onClick={() => !disabled && setQuantity(qty)}
                      disabled={disabled}
                      className={`w-full py-1.5 text-xs rounded-lg border font-medium transition-all duration-150 ${
                        quantity === qty
                          ? "bg-gray-900 text-white border-gray-900"
                          : disabled
                          ? "bg-gray-50 text-gray-300 border-gray-100 cursor-not-allowed"
                          : "bg-white text-gray-600 border-gray-200 hover:border-gray-400"
                      }`}
                    >
                      {qty}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {import.meta.env.DEV && canRequestStockNotice && (
            <button
              type="button"
              onClick={() => {
                addToCart(product, selectedColor ?? "", selectedWeight ?? 0, quantity, true);
                triggerAddedFeedback();
              }}
              className="w-full rounded-xl border border-dashed border-purple-400 px-3 py-2 text-sm font-semibold text-purple-700 hover:bg-purple-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
            >
              {justAdded ? "¡Agregado!" : "DEV: agregar sin stock"}
            </button>
          )}
          {usesWgSkuPicker(product) ? <WgCatalogPurchaseAction product={product} quantity={quantity} itemId={product.itemId} justAdded={justAdded}
            cartQuantity={(variant) => items.find((item) => item.product.id === variant.id)?.quantity ?? 0}
            onAdd={(variant) => { addToCart(variant, "", 0, quantity); triggerAddedFeedback(); }} /> : canRequestStockNotice ? (
            <button
              type="button"
              onClick={() => setIsStockWaitOpen(true)}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-gray-900 bg-gray-900 px-3 py-2 text-center text-sm font-semibold leading-tight text-white shadow-sm transition-all duration-200 hover:bg-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-yellow-500 focus-visible:ring-offset-2 active:scale-[0.97]"
            >
              <Bell className="h-4 w-4 flex-shrink-0" />
              <span className="sm:hidden">Avisarme</span>
              <span className="hidden sm:inline">Avisarme cuando ingrese</span>
            </button>
          ) : (
          <button
            onClick={handleAddToCart}
            disabled={!canAddToCart || isOverStock}
            className={`w-full flex items-center justify-center gap-2 py-2 sm:py-2.5 rounded-xl text-sm font-semibold transition-all duration-200 active:scale-[0.97] ${
              justAdded
                ? "bg-emerald-500 text-white"
                : canAddToCart && !isOverStock
                ? "bg-yellow-400 hover:bg-yellow-500 text-gray-900"
                : "bg-gray-100 text-gray-400 cursor-not-allowed"
            }`}
          >
            {justAdded ? (
              <>
                <Check className="w-4 h-4" />
                ¡Agregado!
              </>
            ) : canAddToCart && !isOverStock ? (
              <>
                <ShoppingCart className="w-4 h-4" />
                Agregar
              </>
            ) : (
              hasStockInOtherColor ? "Sin stock en este color" : "Sin stock"
            )}
          </button>
          )}
        </div>
      </div>
      <StockWaitRequestModal
        isOpen={isStockWaitOpen}
        onClose={() => setIsStockWaitOpen(false)}
        productName={product.name}
        productoId={selectedItemId}
      />
    </article>
  );
}
