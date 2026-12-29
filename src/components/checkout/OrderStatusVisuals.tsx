import { useState } from "react";

const COLORS = ["#fde047", "#22c55e", "#3b82f6", "#ec4899", "#f97316"];

export function Confetti() {
  // Se sortea una vez: al actualizar el estado del pedido no vuelve a caer.
  const [pieces] = useState(() => Array.from({ length: 22 }, () => ({
    left: `${Math.random() * 100}%`,
    top: `-${5 + Math.random() * 10}%`,
    width: `${6 + Math.random() * 8}px`,
    height: `${10 + Math.random() * 14}px`,
    background: COLORS[Math.floor(Math.random() * COLORS.length)],
    animationDuration: `${3 + Math.random() * 3}s`,
    animationDelay: `${Math.random() * 1.5}s`,
  })));
  return (
    <div className="confetti-wrap" aria-hidden="true">
      {pieces.map((style, index) => <div key={index} className="confetti-piece" style={style} />)}
    </div>
  );
}

export type SplashKind = "loading" | "success" | "fail";

export function OrderSplash({ kind, exiting, title, sub }: { kind: SplashKind; exiting: boolean; title: string; sub: string }) {
  return (
    <div className={`splash splash-${kind} ${exiting ? "exiting" : ""}`}>
      <div className="splash-icon">
        {kind === "loading" ? <div className="splash-spinner" /> : (
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            {kind === "success" ? <polyline points="20 6 9 17 4 12" /> : <><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></>}
          </svg>
        )}
      </div>
      <p className="splash-text">{title}</p>
      <p className="splash-sub">{sub}</p>
    </div>
  );
}
