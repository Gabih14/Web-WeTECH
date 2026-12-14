import { Link } from "react-router-dom";
import { Printer, Shapes, Wrench, Lock } from "lucide-react";
import { ContactInfo } from "../components/home/ContactInfo";
import Logo from "../assets/Logo WeTECH Negro PNG.png";
import Slogan from "../assets/filamentso-removebg-preview.webp";
import filamentoCategoria from "../assets/Grilon_pla_piel.jpeg";
import impresoraCategoria from "../assets/CR6 S.png";
import repuestoCategoria from "../assets/racor 6mm plastico web2_Impresora 3D Creality CR-10 SMART Mendoza v2.jpg";
import { Reviews } from "../components/home/ReviewSection";
import { useSEO } from "../hooks/useSEO";

const categories = [
  {
    id: "FILAMENTO 3D",
    name: "Filamentos",
    description:
      "Descubre nuestra amplia gama de filamentos PLA y técnicos para tus proyectos.",
    icon: Shapes,
    image: filamentoCategoria,
    locked: false,
  },
  {
    id: "IMPRESORAS 3D",
    name: "Impresoras 3D",
    description:
      "Encuentra la impresora perfecta. Incluye curso de uso y armado gratuito.",
    icon: Printer,
    image: impresoraCategoria,
    locked: true,
  },
  {
    id: "REPUESTOS & ACCESORIOS",
    name: "Repuestos y Accesorios",
    description:
      "Todo lo que necesitas para mantener tu impresora funcionando perfectamente.",
    icon: Wrench,
    image: repuestoCategoria,
    locked: false,
  },
];

export function HomePage() {
  useSEO({
    title: "WeTECH | Impresion 3D, filamentos y repuestos en Argentina",
    description:
      "Compra filamentos 3D, repuestos, accesorios e impresoras 3D en WeTECH. Atencion especializada para makers, emprendedores y empresas.",
    canonicalPath: "/",
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 font-sans w-full overflow-x-hidden">
      <div id="categories" className="text-center mb-8 gap-4">
        <div className="flex flex-col md:flex-row items-center justify-center">
          <img src={Logo} alt="Logo WeTECH" className="mx-auto h-24 md:h-48" />
          <Link to={"/products?category=FILAMENTO+3D"}>
            <img
              src={Slogan}
              alt="Slogan WeTECH"
              className="mx-auto h-32 md:h-56 pt-4 md:pt-0"
            />
          </Link>
        </div>
      </div>

      {/* Sección de Categorías */}
      <div className="flex flex-row gap-2 md:grid md:grid-cols-2 lg:grid-cols-3 md:gap-8 my-16">
        {categories.map((category) => {
          const Icon = category.icon;

          if (category.locked) {
            return (
              <div
                key={category.id}
                className="group relative overflow-hidden rounded-lg shadow-lg flex-1 cursor-not-allowed"
              >
                <div className="absolute inset-0">
                  <img
                    src={category.image}
                    alt={category.name}
                    className="h-full w-full object-cover opacity-40 grayscale"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-black/50" />
                </div>
                <div className="relative p-3 md:p-16 h-32 md:h-full flex flex-col items-center justify-center text-center text-white">
                  <div className="absolute top-2 right-2 md:top-4 md:right-4 bg-gray-800 bg-opacity-90 p-1.5 md:p-2 rounded-full">
                    <Lock className="h-4 w-4 md:h-6 md:w-6 text-gray-300" />
                  </div>
                  <Icon className="h-8 w-8 md:h-12 md:w-12 mb-2 md:mb-4 opacity-60" />
                  <h3 className="text-base sm:text-lg md:text-2xl font-bold mb-1 md:mb-2">
                    {category.name}
                  </h3>
                  <span className="text-xs md:text-sm bg-gray-800 bg-opacity-75 px-2 md:px-3 py-1 rounded-full mt-1 md:mt-2">
                    Disponible en el local
                  </span>
                </div>
              </div>
            );
          }

          return (
            <Link
              key={category.id}
              to={`/products?category=${encodeURIComponent(category.id)}`}
              className="group relative overflow-hidden rounded-lg shadow-lg hover:shadow-xl transition-shadow flex-1"
            >
              <div className="absolute inset-0">
                <img
                  src={category.image}
                  alt={category.name}
                  className="h-full w-full object-cover transform group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-black/30" />
              </div>
              <div className="relative p-3 md:p-16 h-32 md:h-full flex flex-col items-center justify-center text-center text-white">
                <Icon className="h-8 w-8 md:h-12 md:w-12 mb-2 md:mb-4" />
                <h3 className="text-base sm:text-lg md:text-2xl font-bold mb-1 md:mb-2">
                  {category.name}
                </h3>
              </div>
            </Link>
          );
        })}
      </div>
      {/* Sección Reseñas */}
      <section className="mt-12">
        <h2 className="text-2xl font-bold text-gray-900 mb-4 text-center">
          Opiniones de nuestros clientes
        </h2>
        <Reviews />
      </section>

      {/* Sección Franquicias */}
      <section
        id="franquicias"
        className="bg-gray-50 py-2 my-14 rounded-lg shadow-md"
      >
        <div className="max-w-4xl mx-auto text-center px-4 sm:px-6 lg:px-8">
          <h2 className="text-2xl font-bold text-gray-900 sm:text-4xl mb-2">
            Franquicias
          </h2>
          <p className="text-2x1 text-gray-700 mb-2">
            <span className="font-bold">¡Es tu momento de emprender!</span>{" "}
            Sumate a nuestra franquicia y llevá la revolución 3D a tu provincia.
          </p>
          <Link
            to="/franquicias/mendoza"
            className="inline-block px-6 py-2 bg-yellow-500 text-white font-semibold rounded-lg shadow hover:bg-yellow-700 transition"
          >
            Más info
          </Link>
        </div>
      </section>
      {/* Sección Visitános */}
      <h2
        id="visit"
        className="text-3xl font-bold text-gray-900 sm:text-4xl mb-4"
      >
        VISITANOS
      </h2>
      {/* Sección Contacto */}
      <ContactInfo />

      {/* Sección En Desarrollo */}
      {/* <section className="bg-gradient-to-r from-yellow-50 to-yellow-100 my-10 py-6 sm:py-8  lg:my-16 rounded-xl shadow-lg border-l-4 border-yellow-500">
        <div className="max-w-4xl mx-auto text-center px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row items-center justify-center mb-4 sm:mb-6">
            <div className="bg-yellow-200 p-2 sm:p-3 rounded-full mb-3 sm:mb-0 sm:mr-3">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="h-6 w-6 sm:h-8 sm:w-8 text-yellow-700"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                />
              </svg>
            </div>
            <h2 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-900 text-center sm:text-left">
              Estamos Mejorando Para Vos
            </h2>
          </div>

          <div className="bg-white p-4 sm:p-6 rounded-lg shadow-md mb-4 sm:mb-6">
            <p className="text-base sm:text-lg text-gray-700 mb-3 sm:mb-4 leading-relaxed">
              Nuestro sitio web está en{" "}
              <span className="font-semibold text-yellow-700">
                constante desarrollo
              </span>{" "}
              para brindarte la mejor experiencia de compra posible.
            </p>
            <p className="text-sm sm:text-base text-gray-600 mb-4 leading-relaxed">
              Tu opinión es fundamental para nosotros. Si tenés ideas,
              sugerencias o encontrás algo que podamos mejorar, no dudes en
              escribirnos.
            </p>

            <div className="bg-yellow-50 p-3 sm:p-4 rounded-lg border border-yellow-200">
              <p className="text-xs sm:text-sm font-medium text-gray-800 mb-2">
                📧 Envianos tus sugerencias:
              </p>
              <a
                href="mailto:hernandezg.alvarez@gmail.com"
                className="inline-flex flex-col sm:flex-row items-center text-yellow-700 hover:text-yellow-900 font-semibold transition-colors duration-200 break-all"
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className="h-4 w-4 sm:h-5 sm:w-5 mb-1 sm:mb-0 sm:mr-2"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                  />
                </svg>
                <span className="text-xs sm:text-sm lg:text-base">
                  hernandezg.alvarez@gmail.com
                </span>
              </a>
            </div>
          </div>

          <p className="text-xs sm:text-sm text-gray-500 italic">
            Gracias por tu paciencia y por ayudarnos a crecer 🚀
          </p>
        </div>
      </section> */}
    </div>
  );
}
