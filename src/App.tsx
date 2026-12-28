import { lazy, Suspense, useEffect } from "react";
import { Routes, Route, useLocation } from "react-router-dom";
import { HomePage } from "./pages/HomePage";
import { ProductsPage } from "./pages/ProductsPage";
import Navbar from "./components/layout/Navbar";
import { AuthProvider } from "./context/AuthContext";
import { CartProvider } from "./context/CartContext";
import { EcommerceUserProvider } from "./context/EcommerceUserContext";
import { ProductPage } from "./pages/ProductPage";
import SearchResultsPage from "./pages/SearchResultsPage";
import { Footer } from "./components/layout/Footer";
import Checkout from "./components/checkout/Checkout";
import PaymentCallback from "./pages/PaymentCallback";
import { Franquicias } from "./pages/Franquicias";
import { UnderDevelopment } from "./pages/UnderDevelopment";
import { NotFoundPage } from "./pages/NotFoundPage";
import { useMetaPixel } from "./hooks/useMetaPixel";
import { captureCouponFromSearch } from "./utils/couponPrefill";

// Recorrido de validacion interno: en produccion no existe ni la ruta ni el codigo.
const WgQuotePreview = import.meta.env.DEV
  ? lazy(() => import("./pages/WgQuotePreview"))
  : null;
// Ensayo V3 -> V4: igual que la vista previa, inexistente en el build de produccion.
const WgCheckoutTrial = import.meta.env.DEV
  ? lazy(() => import("./pages/WgCheckoutTrial"))
  : null;
const WgSandboxCheckout = import.meta.env.DEV
  ? lazy(() => import("./pages/WgSandboxCheckout"))
  : null;

function CouponUrlCapture() {
  const location = useLocation();

  useEffect(() => {
    captureCouponFromSearch(location.search, window.sessionStorage);
  }, [location.search]);

  return null;
}

function App() {

  useMetaPixel();

  return (
    <div className="grid grid-rows-[auto_1fr_auto] min-h-screen bg-gray-100 overflow-x-hidden">
      {" "}
      {/* bg-gradient-to-b from-yellow-50 to-yellow-500 */}
      <EcommerceUserProvider>
        <AuthProvider>
          <CartProvider>
            <CouponUrlCapture />
            <Navbar />
            <main className="pt-48 sm:pt-44 w-full overflow-x-hidden">
              {import.meta.env.DEV && import.meta.env.VITE_API_URL === 'http://127.0.0.1:3000' && <a className="block bg-amber-100 p-3 text-center font-semibold text-amber-950" href="/laboratorio/wg">Laboratorio local · Comprar en WG PRUEBA</a>}
              <Routes>
                {WgSandboxCheckout && <Route path="/laboratorio/wg" element={<Suspense fallback={null}><WgSandboxCheckout /></Suspense>} />}
                <Route path="/" element={<HomePage />} />
                <Route path="/search" element={<SearchResultsPage />} />
                <Route path="/products" element={<ProductsPage />} />
                <Route path="/product/*" element={<ProductPage />} />
                <Route path="/checkout" element={<Checkout />} />
                <Route
                  path="/checkout/callback"
                  element={<PaymentCallback />}
                />{" "}
                {/* http://localhost:5173/checkout/callback?payment_id=12345 */}
                <Route path="/franquicias/:provincia" element={<Franquicias />} />
                <Route path="/under-development" element={<UnderDevelopment />} />
                {WgQuotePreview && (
                  <Route
                    path="/validacion-wg/presupuesto"
                    element={<Suspense fallback={null}><WgQuotePreview /></Suspense>}
                  />
                )}
                {WgCheckoutTrial && (
                  <Route
                    path="/validacion-wg/checkout"
                    element={<Suspense fallback={null}><WgCheckoutTrial /></Suspense>}
                  />
                )}
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </main>
            <Footer />
          </CartProvider>
        </AuthProvider>
      </EcommerceUserProvider>
    </div>
  );
}

export default App;
