import type { Config } from "../config/env.ts";
import type { TemporaryDesktop } from "../lib/desktop.ts";
import { ChannelWatch } from "./channel-watch.ts";
import { DmDiscovery } from "./dm-discovery.ts";
import { dmUri, PersonalInbox } from "./personal.ts";
export function createDomainContext(env: Config, temporary?: TemporaryDesktop) {
  const personal = new PersonalInbox(env.personal);
  const discovery = !temporary && env.personal.dmIndex ? new DmDiscovery(env.personal) : undefined;
  const watch = new ChannelWatch(env.personal, temporary, discovery);
  return {
    env,
    watch,
    discovery,
    temporary,
    desktopLive: !temporary && [...env.personal.channels.values()].some((c) => c.source === "rpc"),
    personal,
    activity: personal,
    activityUri: dmUri,
    live: env.live && env.personal.read.size > 0,
    close: () => {
      watch.stop();
      discovery?.stop();
      temporary?.close();
      personal.close();
    },
  };
}
export type DomainContext = ReturnType<typeof createDomainContext>;
export type RequestContext = DomainContext & { signal: AbortSignal };
