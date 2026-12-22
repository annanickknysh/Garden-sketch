export const toasts = $state({ items: [] as { id: number; text: string }[] });

let seq = 0;

export function toast(text: string): void {
  const id = ++seq;
  toasts.items = [...toasts.items, { id, text }];
  setTimeout(() => {
    toasts.items = toasts.items.filter((t) => t.id !== id);
  }, 2500);
}
