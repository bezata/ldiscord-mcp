import { channelTools } from "./tools/channels.ts";
import { personalTools } from "./tools/personal.ts";
export const toolRegistry = [...personalTools, ...channelTools];
