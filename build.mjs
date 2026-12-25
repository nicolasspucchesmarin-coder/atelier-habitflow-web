// La web no necesita compilarse. Esto solo copia sus archivos a dist/, que es la carpeta que publica
// .github/workflows/pages.yml en GitHub Pages.
import { cpSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
for (const item of ["index.html", "privacidad.html", "admin.html", "firestore.rules", "manifest.json", "sw.js", "icons", "src", "vendor"]) {
  cpSync(item, `dist/${item}`, { recursive: true });
}
