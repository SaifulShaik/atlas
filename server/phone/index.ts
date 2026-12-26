import nodePath from 'node:path';
import type { PhoneStatus } from '../../shared/types.ts';
import { configDir } from '../config.ts';
import type { Ctx } from '../context.ts';
import type { Workspaces } from '../workspaces.ts';
import { PhoneDoor, type DoorOptions } from './door.ts';
import type { AppLink } from './link.ts';
import { ReminderDesk } from './reminders.ts';

export interface PhoneOptions {
  dir?: string;
  link?: AppLink | null;
  now?: () => Date;
  /** Milliseconds of quiet before a change of the notes reaches the list of reminders. */
  quiet?: number;
  /** For tests, which stay on this computer. */
  door?: Pick<DoorOptions, 'port' | 'address' | 'openssl' | 'now'>;
}

/** Everything about the phone. It outlives a switch of the workspace, and it is off until somebody switches it on. */
export class Phone {
  readonly reminders: ReminderDesk;
  /** The way in over the Wi-Fi. */
  readonly door: PhoneDoor;

  private constructor(reminders: ReminderDesk, door: PhoneDoor) {
    this.reminders = reminders;
    this.door = door;
  }

  static async open(desk: Workspaces, log: (message: string) => void, { dir = configDir(), link = null, now, quiet, door }: PhoneOptions = {}): Promise<Phone> {
    let ready = false;
    const tell = (): void => {
      if (ready) desk.ctx.events.send({ type: 'phone', phone: phone.status(desk.ctx) });
    };
    let following = false;
    const follow = (on: boolean): void => {
      if (on !== following) void link?.ask('network.follow', { on }).catch(() => {});
      following = on;
    };
    const phone = new Phone(await ReminderDesk.open({ dir, link, now, quiet, tell }), await PhoneDoor.open({ dir: nodePath.join(dir, 'phone'), tell, log, follow, ...door }));
    ready = true;
    const look = (): void => void phone.door.look();
    const enter = (): void => {
      phone.reminders.follow(desk.ctx);
      desk.ctx.events.onWatched((watched) => watched && look());
    };
    enter();
    link?.onNews((news) => news === 'network' && look());
    desk.onNews((news) => {
      if (news.type === 'opened') {
        // The code on the screen was for the workspace that is closed now.
        phone.door.closeCode();
        enter();
      }
      if (news.type === 'edited') phone.reminders.later();
      if (news.type === 'removed') {
        void phone.reminders.forget(news.id);
        void phone.door.forget(news.id);
      }
    });
    return phone;
  }

  status(ctx: Ctx): PhoneStatus {
    return { reminders: this.reminders.status(ctx), access: this.door.status() };
  }

  async close(): Promise<void> {
    await this.door.close();
    await this.reminders.close();
  }
}
