import { useEffect, useState } from "react";
import { createWgReservationApi } from "../services/wgReservation";
import { requestWgQuote } from "../services/wgQuote";
import { WgCheckoutFlow } from "../utils/wgReservation";
import { wgStoreStorage } from "../utils/wgStore";

/** Un flujo por pantalla. Tras una recarga recupera el pedido en curso. */
export function useWgStoreCheckout() {
  const [flow] = useState(() => new WgCheckoutFlow(
    createWgReservationApi(import.meta.env.VITE_API_URL, requestWgQuote),
    wgStoreStorage(window.sessionStorage),
  ));
  const [state, setState] = useState(flow.getState);
  useEffect(() => {
    const unsubscribe = flow.subscribe(setState);
    setState(flow.getState());
    void flow.resume();
    return unsubscribe;
  }, [flow]);
  return { flow, state };
}
