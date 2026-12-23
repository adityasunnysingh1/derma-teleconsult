export interface RazorpaySuccess {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}
export interface RazorpayFailure {
  error?: { description?: string; reason?: string };
}
export interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description?: string;
  order_id: string;
  prefill?: { name?: string; email?: string; contact?: string };
  theme?: { color?: string };
  handler?: { success: (r: RazorpaySuccess) => void; failure?: (r: RazorpayFailure) => void };
  modal?: { ondismiss?: () => void };
}
export interface RazorpayInstance {
  open(): void;
  on(event: 'payment.failed', cb: (r: RazorpayFailure) => void): void;
}
export type RazorpayCtor = new (opts: RazorpayOptions) => RazorpayInstance;

declare global {
  interface Window { Razorpay?: RazorpayCtor }
}

const SRC = 'https://checkout.razorpay.com/v1/checkout.js';
let loading: Promise<RazorpayCtor> | null = null;

export function razorpayKey(): string | undefined {
  const k = import.meta.env.VITE_RAZORPAY_KEY_ID as string | undefined;
  return k && k.trim() ? k.trim() : undefined;
}

export function loadRazorpay(): Promise<RazorpayCtor> {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (loading) return loading;

  loading = new Promise<RazorpayCtor>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SRC}"]`);
    const script = existing ?? document.createElement('script');
    const done = () => {
      if (window.Razorpay) resolve(window.Razorpay);
      else reject(new Error('Razorpay script loaded but global missing'));
    };
    script.addEventListener('load', done);
    script.addEventListener('error', () => { loading = null; reject(new Error('Failed to load Razorpay')); });
    if (!existing) {
      script.src = SRC;
      script.async = true;
      document.head.appendChild(script);
    }
    window.setTimeout(() => {
      if (window.Razorpay) resolve(window.Razorpay);
      else { loading = null; reject(new Error('Razorpay load timed out')); }
    }, 8000);
  });
  return loading;
}
