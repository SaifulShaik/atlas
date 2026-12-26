import type { PhoneStatus } from '../../shared/types.ts';
import { configDir } from '../config.ts';
import type { Ctx } from '../context.ts';
import type { Workspaces } from '../workspaces.ts';
import type { AppLink } from './link.ts';
import { ReminderDesk } from './reminders.ts';

export interface PhoneOptions {
  dir?: string;
  link?: AppLink | null;
  now?: () => Date;
  /** Milliseconds of quiet before a change of the notes reaches the list of reminders. */
  quiet?: number;
}

/** Everything about the phone. It outlives a switch of the workspace, and it is off until somebody switches it on. */
export class Phone {
  readonly reminders: ReminderDesk;

  private constructor(reminders: ReminderDesk) {
    this.reminders = reminders;
  }

  static async open(desk: Workspaces, { dir = configDir(), link = null, now, quiet }: PhoneOptions = {}): Promise<Phone> {
    const tell = (): void => desk.ctx.events.send({ type: 'phone', phone: phone.status(desk.ctx) });
    const phone = new Phone(await ReminderDesk.open({ dir, link, now, quiet, tell }));
    phone.reminders.follow(desk.ctx);
    desk.onNews((news) => {
      if (news.type === 'opened') phone.reminders.follow(desk.ctx);
      if (news.type === 'edited') phone.reminders.later();
      if (news.type === 'removed') void phone.reminders.forget(news.id);
    });
    return phone;
  }

  status(ctx: Ctx): PhoneStatus {
    return { reminders: this.reminders.status(ctx) };
  }

  async close(): Promise<void> {
    await this.reminders.close();
  }
}
