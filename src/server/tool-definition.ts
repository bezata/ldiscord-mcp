import type { z } from "zod";
import type { Config } from "../config/env.ts";
import type { RequestContext } from "../domain/context.ts";

type Scope =
  | "desktop"
  | "channels"
  | "klipy"
  | "personal"
  | "personalList"
  | "personalRead"
  | "personalWrite"
  | "personalLive";
type Definition<I extends z.ZodObject, O extends z.ZodObject> = {
  name: string;
  title: string;
  description: string;
  scope: Scope;
  inputSchema: I;
  example: z.input<I>;
  changesSession?: boolean;
  outputSchema: O;
  external?: boolean;
  destructive?: boolean;
  idempotent?: boolean;
  handler: (context: RequestContext, args: z.output<I>) => z.input<O> | Promise<z.input<O>>;
};
export function tool<I extends z.ZodObject, O extends z.ZodObject>(d: Definition<I, O>) {
  const read = d.scope !== "personalWrite" && !d.changesSession;
  return {
    name: d.name,
    title: d.title,
    description: d.description,
    scope: d.scope,
    inputSchema: d.inputSchema.meta({ examples: [d.example] }) as z.ZodObject,
    example: d.example,
    outputSchema: d.outputSchema as z.ZodObject,
    annotations: {
      readOnlyHint: read,
      destructiveHint: d.destructive ?? false,
      idempotentHint: read || Boolean(d.idempotent),
      openWorldHint: d.external ?? true,
    },
    enabled: (env: Config) => {
      const p = env.personal;
      return {
        personal: true,
        personalList: Boolean(p.discovery || p.read.size),
        personalRead: Boolean(p.read.size),
        personalWrite: Boolean(p.write.size && process.platform === "darwin"),
        personalLive: Boolean(p.read.size && env.live),
        channels: p.channels.size > 0,
        desktop: [...p.channels.values()].some((c) => c.source === "rpc"),
        klipy: Boolean(env.klipy),
      }[d.scope];
    },
    handler: async (ctx: RequestContext, input: unknown) =>
      d.outputSchema.parse(await d.handler(ctx, d.inputSchema.parse(input))),
  };
}
