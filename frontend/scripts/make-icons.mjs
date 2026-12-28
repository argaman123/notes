// Renders the app icon (two light lines, then a short teal one, on black) to PNGs with WebKit.
import { fileURLToPath } from 'node:url'
import { webkit } from 'playwright'
const svg = (scale, round) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect width="100" height="100" rx="${round ? 22.5 : 0}" fill="#0B0B0B"/>
  <g transform="translate(50 50) scale(${scale}) translate(-50 -50)">
    <rect x="20" y="26.5" width="60" height="11" rx="5.5" fill="#DDE1E6"/>
    <rect x="20" y="44.5" width="60" height="11" rx="5.5" fill="#DDE1E6"/>
    <rect x="20" y="62.5" width="32" height="11" rx="5.5" fill="#2BC4C4"/>
  </g></svg>`
const out = fileURLToPath(new URL('../public/', import.meta.url))
const browser = await webkit.launch()
const page = await browser.newPage()
// Computers show an icon as it is, so those have their own round corners. Phones cut the shape themselves: the Apple
// and maskable ones are full squares, and a maskable one may become a circle, so its mark stays in the middle 80%.
for (const [name, size, scale, round] of [['icon-512.png', 512, 1, true], ['icon-192.png', 192, 1, true], ['apple-touch-icon.png', 180, 1, false], ['icon-maskable-512.png', 512, 0.8, false]]) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg(scale, round)}`)
  await page.screenshot({ path: out + name, omitBackground: true })
}
await browser.close()
console.log('icons written')
