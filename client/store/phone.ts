import { create } from 'zustand';
import type { PhoneStatus } from '../../shared/types.ts';
import { api } from '../lib/api.ts';

/** Reminders on the phone and the way in over the Wi-Fi. Null until it is here, and always on a phone. */
export const usePhone = create<{ phone: PhoneStatus | null }>()(() => ({ phone: null }));

export const setPhone = (phone: PhoneStatus): void => usePhone.setState({ phone });

export async function loadPhone(): Promise<void> {
  const phone = await api.phone().catch(() => null);
  if (phone) setPhone(phone);
}
