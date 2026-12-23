import sharp from 'sharp'
const mark = `<g stroke="#fff" stroke-width="16" stroke-linecap="round"><path d="M156 196v204M256 128v190M356 92v190"/></g>
<rect x="124" y="244" width="64" height="112" rx="8" fill="#fff"/><rect x="224" y="176" width="64" height="100" rx="8" fill="#0d6472" stroke="#fff" stroke-width="16"/><rect x="324" y="132" width="64" height="104" rx="8" fill="#fff"/>`
const svg = (r, s = 1) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="${r}" fill="#0d6472"/><g transform="translate(256 256) scale(${s}) translate(-256 -246)">${mark}</g></svg>`
const { writeFile } = await import('node:fs/promises')
await writeFile('public/icon.svg', svg(112))
await sharp(Buffer.from(svg(112))).resize(192).png().toFile('public/icon-192.png')
await sharp(Buffer.from(svg(112))).resize(512).png().toFile('public/icon-512.png')
await sharp(Buffer.from(svg(0, 0.8))).resize(512).png().toFile('public/icon-maskable.png')
await sharp(Buffer.from(svg(0, 0.9))).resize(180).png().toFile('public/apple-touch-icon.png')
