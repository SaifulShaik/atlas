import { createHash } from 'node:crypto';
import nodePath from 'node:path';
import { readOrders, type Order } from '../shared/talk/orders.ts';
import { configDir, getPrivate, putPrivate } from './config.ts';

/** They live outside the vault, because a vault can come from somebody else and must not start anything here. */
const fileOf = (vault: string): string => nodePath.join(configDir(), 'orders', `${createHash('sha256').update(vault).digest('hex').slice(0, 32)}.json`);

export async function getOrders(vault: string): Promise<Order[]> {
  const saved = await getPrivate(fileOf(vault));
  return saved?.vault === vault ? readOrders(saved.orders) : [];
}

export async function putOrders(vault: string, orders: unknown): Promise<Order[]> {
  const checked = readOrders(orders);
  await putPrivate(fileOf(vault), { vault, orders: checked });
  return checked;
}
