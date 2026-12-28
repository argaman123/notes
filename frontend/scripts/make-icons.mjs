// Renders the app icon (Lines: black, a cyan line over two light ones) to PNGs with WebKit.
import { fileURLToPath } from 'node:url'
import { webkit } from 'playwright'
const svg = (scale) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect width="100" height="100" fill="#0B0B0B"/>
  <g transform="translate(50 50) scale(${scale}) translate(-50 -49)">
    <rect x="24" y="30" width="52" height="10" rx="5" fill="#2BC4C4"/>
    <rect x="24" y="46" width="52" height="8" rx="4" fill="#D9D9D9"/>
    <rect x="24" y="60" width="34" height="8" rx="4" fill="#D9D9D9"/>
  </g></svg>`
const out = fileURLToPath(new URL('../public/', import.meta.url))
const browser = await webkit.launch()
const page = await browser.newPage()
// Maskable icons may be cropped to a circle, so their mark stays inside the middle 80%.
for (const [name, size, scale] of [['icon-512.png', 512, 1], ['icon-192.png', 192, 1], ['apple-touch-icon.png', 180, 1], ['icon-maskable-512.png', 512, 0.8]]) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>html,body{margin:0;background:#0B0B0B}svg{display:block;width:${size}px;height:${size}px}</style>${svg(scale)}`)
  await page.screenshot({ path: out + name })
}
await browser.close()
console.log('icons written')
