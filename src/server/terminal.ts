import { name, version } from "../config/identity.ts";

export function theme(color: boolean) {
  const tint = (code: string) => (s: string) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  const accent = tint("1;38;5;105");
  const strong = tint("1");
  const ok = tint("38;5;78");
  const quiet = tint("2");
  return {
    banner: [
      accent("  ╭─────────╮"),
      `${accent("  │  •   •  │")}   ${strong(name)}  ${quiet(`v${version}`)}`,
      `${accent("  ╰──╮  ╭───╯")}   Discord for Codex & Claude`,
      accent("     ╰──╯"),
    ].join("\n"),
    heading: (n: number, text: string) => `\n  ${accent(`${n} / 3`)}  ${strong(text)}\n`,
    option: (key: string, text: string) => `    ${accent(key)}   ${text}`,
    success: (text: string) => `  ${ok("✓")} ${text}`,
    hint: (text: string) => `  ${quiet(text)}`,
    prompt: (text: string) => `\n  ${accent("›")} ${text} `,
  };
}

export const ui = theme(
  Boolean(process.stderr.isTTY && process.env.TERM !== "dumb" && process.env.NO_COLOR === undefined),
);
