// Готує сторінки для статичного хостингу: frontend/public + довідка з docs/ → frontend/dist. Без збирачів і залежностей.
import { cpSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), dist = join(here, "dist");
rmSync(dist, { recursive: true, force: true });
cpSync(join(here, "public"), dist, { recursive: true });
cpSync(join(here, "..", "docs"), join(dist, "manual"), { recursive: true });
writeFileSync(join(dist, "_redirects"), "/rotation /agrozone 301\n/favicon.ico /static/img/logo.svg 302\n"); // адреса з попередніх версій
console.log("frontend/dist готово");
