import { useEffect } from "react";

const ORDER_STATUS_STYLES = `
  @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600&family=Fraunces:ital,wght@0,700;1,400&display=swap');

  * { box-sizing: border-box; }

  .pago-root {
    font-family: 'DM Sans', sans-serif;
    min-height: 100vh;
    background: #f7f5f2;
  }

  /* ── SPLASH ── */
  .splash {
    position: fixed; inset: 0; z-index: 100;
    display: flex; flex-direction: column;
    align-items: center; justify-content: center;
    gap: 20px;
    transition: opacity 0.7s ease, transform 0.7s ease;
  }
  .splash.exiting {
    opacity: 0;
    transform: scale(1.06);
    pointer-events: none;
  }
  .splash-loading { background: #f0f6ff; }
  .splash-success { background: #22c55e; }
  .splash-fail    { background: #ef4444; }

  .splash-icon {
    width: 88px; height: 88px;
    border-radius: 50%;
    display: flex; align-items: center; justify-content: center;
    animation: pop 0.5s cubic-bezier(.34,1.56,.64,1) both;
  }
  .splash-loading .splash-icon { background: #dbeafe; }
  .splash-success .splash-icon { background: rgba(255,255,255,0.25); }
  .splash-fail    .splash-icon { background: rgba(255,255,255,0.25); }

  .splash-text {
    font-family: 'Fraunces', serif;
    font-size: 2rem; font-weight: 700;
    text-align: center; padding: 0 24px;
    animation: fadeUp 0.6s 0.2s both;
  }
  .splash-loading .splash-text { color: #1e40af; }
  .splash-success .splash-text { color: #fff; }
  .splash-fail    .splash-text { color: #fff; }

  .splash-sub {
    font-size: 1rem; opacity: 0.85; text-align: center; padding: 0 24px;
    animation: fadeUp 0.6s 0.35s both;
  }
  .splash-loading .splash-sub { color: #3b82f6; }
  .splash-success .splash-sub { color: rgba(255,255,255,0.9); }
  .splash-fail    .splash-sub  { color: rgba(255,255,255,0.9); }

  /* Spinner inside splash */
  .splash-spinner {
    width: 48px; height: 48px;
    border: 4px solid #93c5fd;
    border-top-color: #3b82f6;
    border-radius: 50%;
    animation: spin 0.9s linear infinite;
  }

  /* ── CONTENT ── */
  .content-wrap {
    max-width: 520px; margin: 0 auto;
    padding: 40px 20px 60px;
    animation: fadeUp 0.5s 0.1s both;
  }

  .status-badge {
    display: inline-flex; align-items: center; gap: 8px;
    padding: 6px 16px; border-radius: 999px;
    font-size: 0.8rem; font-weight: 600; letter-spacing: 0.05em;
    text-transform: uppercase; margin-bottom: 12px;
  }
  .badge-success { background: #dcfce7; color: #16a34a; }
  .badge-fail    { background: #fee2e2; color: #dc2626; }
  .badge-loading { background: #dbeafe; color: #2563eb; }

  .page-title {
    font-family: 'Fraunces', serif;
    font-size: 1.75rem; font-weight: 700; line-height: 1.2;
    color: #111; margin: 0 0 6px;
  }
  .page-sub {
    color: #6b7280; font-size: 0.95rem; margin: 0 0 28px;
  }

  .card {
    background: #fff; border-radius: 16px;
    padding: 22px 24px; margin-bottom: 16px;
    border: 1px solid #e5e7eb;
    box-shadow: 0 1px 4px rgba(0,0,0,0.04);
  }
  .card-title {
    font-size: 0.75rem; font-weight: 600; letter-spacing: 0.06em;
    text-transform: uppercase; color: #9ca3af; margin: 0 0 14px;
  }

  .pending-notice {
    background: #fff7ed; border: 1.5px solid #fdba74;
    border-radius: 14px; padding: 16px 18px; margin-bottom: 16px;
    color: #9a3412; font-size: 0.9rem; line-height: 1.5;
  }
  .pending-notice strong { color: #7c2d12; }

  .order-row {
    display: flex; justify-content: space-between; align-items: baseline;
    padding: 6px 0; border-bottom: 1px solid #f3f4f6; font-size: 0.9rem;
  }
  .order-row:last-child { border-bottom: none; }
  .order-row-label { color: #6b7280; }
  .order-row-value { font-weight: 500; color: #111; text-align: right; }

  .order-total {
    display: flex; justify-content: space-between;
    padding-top: 14px; margin-top: 4px;
    border-top: 2px solid #111;
    font-weight: 700; font-size: 1.05rem;
  }
  .order-summary-note {
    font-size: 0.82rem;
    color: #6b7280;
    line-height: 1.45;
    margin: 12px 0 0;
  }

  .product-item {
    display: flex; justify-content: space-between;
    align-items: baseline; padding: 8px 0;
    border-bottom: 1px solid #f3f4f6; font-size: 0.88rem;
  }
  .product-item:last-child { border-bottom: none; }
  .product-name { color: #374151; flex: 1; padding-right: 12px; }
  .product-qty  { color: #9ca3af; font-size: 0.8rem; }
  .product-price { font-weight: 500; color: #111; white-space: nowrap; }

  /* Transfer card */
  .transfer-card {
    background: #fffbeb; border: 1.5px solid #fcd34d;
    border-radius: 16px; padding: 22px 24px; margin-bottom: 16px;
  }
  .transfer-title {
    font-weight: 700; color: #92400e; font-size: 1rem; margin: 0 0 8px;
  }
  .transfer-sub {
    font-size: 0.88rem; color: #a16207; margin: 0 0 14px; line-height: 1.5;
  }
  .transfer-data {
    background: #fef9c3; border-radius: 10px;
    padding: 12px 14px; font-size: 0.83rem;
    color: #78350f; line-height: 1.9; margin-bottom: 14px;
  }
  .transfer-data strong { display: block; margin-bottom: 2px; }

  /* Buttons */
  .btn {
    display: flex; align-items: center; justify-content: center; gap: 8px;
    width: 100%; padding: 13px 20px; border: none; cursor: pointer;
    border-radius: 12px; font-size: 0.93rem; font-weight: 600;
    transition: transform 0.15s, box-shadow 0.15s;
    font-family: 'DM Sans', sans-serif;
  }
  .btn:hover { transform: translateY(-1px); box-shadow: 0 4px 12px rgba(0,0,0,0.1); }
  .btn:active { transform: translateY(0); }
  .btn-green   { background: #16a34a; color: #fff; }
  .btn-blue    { background: #2563eb; color: #fff; }
  .btn-outline { background: #f3f4f6; color: #374151; border: 1px solid #d1d5db; }

  .btn-group { display: flex; flex-direction: column; gap: 10px; }

  /* Feedback */
  .feedback-card {
    background: #eff6ff; border: 1.5px solid #bfdbfe;
    border-radius: 16px; padding: 18px 24px; margin-bottom: 16px;
    text-align: center;
  }
  .feedback-card p { font-size: 0.88rem; color: #1e40af; margin: 0 0 12px; }

  /* Error */
  .error-card {
    background: #fef2f2; border: 1px solid #fecaca;
    border-radius: 12px; padding: 14px 18px; margin-bottom: 16px;
    font-size: 0.85rem; color: #b91c1c;
  }

  /* Confetti */
  .confetti-wrap {
    position: fixed; inset: 0; pointer-events: none; overflow: hidden;
  }
  .confetti-piece {
    position: absolute; border-radius: 2px;
    animation: confettiFall linear forwards;
  }
  @keyframes confettiFall {
    0%   { transform: translateY(-10vh) rotate(0deg);   opacity: 1; }
    100% { transform: translateY(110vh) rotate(720deg); opacity: 0; }
  }

  /* Keyframes */
  @keyframes pop {
    0%   { transform: scale(0.4); opacity: 0; }
    100% { transform: scale(1);   opacity: 1; }
  }
  @keyframes fadeUp {
    from { opacity: 0; transform: translateY(14px); }
    to   { opacity: 1; transform: translateY(0); }
  }
  @keyframes spin {
    to { transform: rotate(360deg); }
  }
  @keyframes pulse-dot {
    0%, 100% { opacity: 1; }
    50%       { opacity: 0.3; }
  }
  .live-dot {
    width: 8px; height: 8px; border-radius: 50%;
    background: #16a34a; display: inline-block;
    animation: pulse-dot 1.4s ease infinite;
  }
`;

/** Estetica de la pantalla de resultado, activa solo mientras se muestra. */
export function useOrderStatusStyles() {
  useEffect(() => {
    const style = document.createElement("style");
    style.textContent = ORDER_STATUS_STYLES;
    document.head.appendChild(style);
    return () => style.remove();
  }, []);
}
