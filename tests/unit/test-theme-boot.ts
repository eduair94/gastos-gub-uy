/**
 * The dark theme must be decided before the first paint (issue #34).
 *
 * The server always renders light. `themeBootScript` runs inline in <head> and `themeBootCss`
 * repaints the Vuetify components that carry the light class until Vue mounts.
 *
 *   npx tsx tests/unit/test-theme-boot.ts
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { darkPalette, lightPalette, THEME_STORAGE_KEY, themeBootCss, themeBootScript } from "../../app/utils/theme";

let failed = 0;
function check(name: string, condition: boolean, detail = ""): void {
  if (!condition) failed++;
  (condition ? console.log : console.error)(`  ${condition ? "✓" : "✗"} ${name}${!condition && detail ? ` -> ${detail}` : ""}`);
}

/** Run the inline script against a fake browser and return the data-theme it sets. */
function boot(saved: string | null, osDark: boolean, storageThrows = false): string | undefined {
  const attrs: Record<string, string> = {};
  runInNewContext(themeBootScript, {
    localStorage: {
      getItem: (key: string) => {
        if (storageThrows) throw new Error("blocked");
        return key === THEME_STORAGE_KEY ? saved : null;
      },
    },
    matchMedia: () => ({ matches: osDark }),
    document: { documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) } },
  });
  return attrs["data-theme"];
}

console.log("🧪 theme boot");
check("no choice + dark OS = dark", boot(null, true) === "dark");
check("no choice + light OS = light", boot(null, false) === "light");
check("a stored light choice beats a dark OS", boot("light", true) === "light");
check("a stored dark choice beats a light OS", boot("dark", false) === "dark");
check("blocked storage does not throw", boot(null, true, true) === undefined);

const names = Object.keys(darkPalette);
check("both palettes name the same colours", names.join() === Object.keys(lightPalette).join());
check("the CSS covers every dark colour", names.every((n) => themeBootCss.includes(`--v-theme-${n}:`)));
check("hex becomes an rgb triplet", themeBootCss.includes("--v-theme-background:11,26,39"), themeBootCss);

const config = readFileSync(resolve(__dirname, "../../app/nuxt.config.ts"), "utf8");
check("nuxt.config injects both in <head>", config.includes("innerHTML: themeBootScript") && config.includes("innerHTML: themeBootCss"));

process.exit(failed ? 1 : 0);
