import { copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import tailwindcss from '@tailwindcss/vite'

// Build bitince dokunulmamış SPA kabuğunun kopyası: dist/spa.html.
// Netlify bilinmeyen her adresi buna yönlendirir (public/_redirects). scripts/prerender.mjs
// sonradan dist/index.html'i ana sayfanın hazır HTML'iyle değiştirse de admin, galerim, sepet
// gibi sayfalar bu boş kabukla açılır. Prerender başarısız olsa bile bu dosya vardır.
const spaShell = (): Plugin => {
  let outDir = 'dist'
  return {
    name: 'spa-shell',
    apply: 'build',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir)
    },
    closeBundle() {
      copyFileSync(join(outDir, 'index.html'), join(outDir, 'spa.html'))
    },
  }
}

export default defineConfig({
  plugins: [
    tailwindcss(),
    spaShell(),
  ],
})
