import { create } from 'zustand';
import type { Order } from '../../shared/talk/orders.ts';
import { api } from '../lib/api.ts';

/** What Atlas does by itself at certain times. */
export const useOrders = create<{ orders: Order[] }>()(() => ({ orders: [] }));

/** Told after every change, so that the clock of the Mac app follows. */
export const onOrders = new Set<() => void>();

export async function loadOrders(): Promise<Order[]> {
  const orders = await api.orders();
  useOrders.setState({ orders });
  return orders;
}

export async function putOrders(next: (orders: Order[]) => Order[]): Promise<void> {
  // The file is the truth. Another window may have changed it.
  useOrders.setState({ orders: await api.putOrders(next(await loadOrders())) });
  for (const tell of onOrders) tell();
}
