import type { Config } from "../config/env.ts";
import type { TemporaryDesktop } from "../lib/desktop.ts";
import { ChannelWatch } from "./channel-watch.ts";
import { dmUri, PersonalInbox } from "./personal.ts";
export function createDomainContext(env: Config, temporary?: TemporaryDesktop) {
  const personal = new PersonalInbox(env.personal);
  const watch = new ChannelWatch(env.personal, temporary);
  return {
    env,
    watch,
    temporary,
    desktopLive: !temporary && [...env.personal.channels.values()].some((c) => c.source === "rpc"),
    personal,
    activity: personal,
    activityUri: dmUri,
    live: env.live && env.personal.read.size > 0,
    close: () => {
      watch.stop();
      temporary?.close();
      personal.close();
    },
  };
}
export type DomainContext = ReturnType<typeof createDomainContext>;
export type RequestContext = DomainContext & { signal: AbortSignal };
