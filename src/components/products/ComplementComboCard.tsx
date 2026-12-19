import { useState } from "react";
import { Check, ShoppingCart } from "lucide-react";
import { Link } from "react-router-dom";
import { useCart } from "../../context/CartContext";
import { useAddToCartFeedback } from "../../hooks/useAddToCartFeedback";
import { getComplementComboAvailableQuantity, type ComplementCombo } from "../../utils/complementCombos";
import { calculateCartPricing } from "../../utils/cartPricing";
import { buildOrderAmounts } from "../../utils/orderPricing";
import { getVariantImage } from "../../utils/pricing";
import { formatPrice } from "../../utils/money";

export function ComplementComboCard({ combo }: { combo: ComplementCombo }) {
  const { items, addToCart } = useCart();
  const [quantity, setQuantity] = useState(1);
  const { justAdded, triggerAddedFeedback } = useAddToCartFeedback();
  const availableQuantity = getComplementComboAvailableQuantity(combo, items);
  const canAdd = quantity <= availableQuantity;
  const selectedItems = combo.components.map((item) => ({ ...item, quantity }));
  const total = buildOrderAmounts({
    products: calculateCartPricing(selectedItems).flatMap((group) => group.lines),
  }).total;

  const handleAdd = () => {
    if (!canAdd) return;
    selectedItems.forEach(({ product, color, weight, quantity: count }) => {
      addToCart(product, color, weight, count);
    });
    triggerAddedFeedback();
  };

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-2xl border border-yellow-200 bg-white shadow-sm transition-shadow hover:shadow-md">
      <div className="relative grid aspect-square grid-cols-2 items-center bg-gray-50">
        <span className="absolute left-3 top-3 z-10 rounded-full bg-yellow-400 px-2 py-1 text-[10px] font-bold text-gray-950">Combo</span>
        {combo.components.map((item) => (
          <Link key={item.product.id} to={`/product/${encodeURIComponent(item.product.slug || item.product.id)}`}>
            <img src={getVariantImage(item.product, item.color, item.weight)} alt={item.product.name} loading="lazy" className="aspect-square w-full object-contain" />
          </Link>
        ))}
        <span aria-hidden="true" className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white px-2 text-xl font-bold">+</span>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-3 sm:p-4">
        <div>
          <h3 className="text-sm font-semibold leading-snug text-gray-900">{combo.product.name}</h3>
          <p className={`mt-0.5 text-[11px] font-medium ${availableQuantity > 0 ? "text-emerald-600" : "text-red-500"}`}>
            {availableQuantity > 0 ? "En stock" : "Sin stock disponible"}
          </p>
        </div>
        <div className="mt-auto">
          <p className="text-base font-bold text-gray-900">${formatPrice(total / quantity)} <span className="text-[11px] font-normal">por combo</span></p>
          <p className="text-[11px] font-medium text-amber-600">Por transferencia. 11,7% OFF; desde 10 combos, 23,5% OFF.</p>
        </div>
        <div>
          <span className="text-[11px] text-gray-400">Cantidad de combos</span>
          <div className="mt-1 grid grid-cols-4 gap-1">
            {[1, 5, 10, 50].map((count) => (
              <button key={count} type="button" onClick={() => setQuantity(count)} disabled={count > availableQuantity} aria-pressed={quantity === count}
                className={`rounded-lg border py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40 ${quantity === count ? "border-gray-900 bg-gray-900 text-white" : "border-gray-200 text-gray-600 hover:border-gray-400"}`}>
                {count}
              </button>
            ))}
          </div>
        </div>
        <button type="button" onClick={handleAdd} disabled={!canAdd}
          className={`flex w-full items-center justify-center gap-2 rounded-xl py-2 text-sm font-semibold transition-colors sm:py-2.5 ${justAdded ? "bg-emerald-500 text-white" : "bg-yellow-400 text-gray-900 hover:bg-yellow-500"} disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400`}>
          {justAdded ? <Check className="h-4 w-4" /> : <ShoppingCart className="h-4 w-4" />}
          {justAdded ? "¡Agregado!" : canAdd ? "Agregar combo" : availableQuantity > 0 ? "Stock insuficiente" : "Sin stock"}
        </button>
      </div>
    </article>
  );
}
