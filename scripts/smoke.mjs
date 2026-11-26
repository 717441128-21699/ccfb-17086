import { chromium } from 'playwright-core'

const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const url = 'http://127.0.0.1:4179/'

const browser = await chromium.launch({
  executablePath: chromePath,
  headless: true,
  args: ['--no-sandbox', '--enable-webgl', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push(`pageerror: ${e.stack || e.message}`))
page.on('console', (msg) => {
  if (msg.type() === 'error' && !msg.text().includes('favicon')) errors.push(`console.error: ${msg.text()}`)
})

await page.goto(url, { waitUntil: 'networkidle' })
await page.waitForSelector('.dojo-canvas', { timeout: 10000 })
await page.waitForTimeout(800)

async function worldToClient(x, y) {
  return page.evaluate(({ x, y }) => {
    const g = window.__dojoGame
    const rect = g.renderer.domElement.getBoundingClientRect()
    const p = new g.rootPos.constructor(x, y, 0).project(g.camera)
    return {
      x: rect.left + (p.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-p.y * 0.5 + 0.5) * rect.height,
    }
  }, { x, y })
}

async function strokeWorld(x0, y0, x1, y1, steps = 34, hold = 24) {
  const a = await worldToClient(x0, y0)
  const b = await worldToClient(x1, y1)
  await page.mouse.move(a.x, a.y)
  await page.waitForTimeout(120)
  await page.evaluate(({ x, y }) => {
    const g = window.__dojoGame
    g.resetTarget()
    g.input.resetPosition(x, y)
    g.rootPos.set(x, y, 0)
    g.rootVel.set(0, 0, 0)
    g.angle = -0.62
    g.desiredAngle = -0.62
    g.angularVel = 0
    g.samplePoints = Array.from({ length: 43 }, (_, i) => g.sampleWorldPoint(i / 42))
    g.prevSamplePoints = g.samplePoints.map((p) => p.clone())
  }, { x: x0, y: y0 })
  await page.waitForTimeout(120)
  await page.mouse.down()
  for (let i = 1; i <= steps; i++) {
    const t = i / steps
    await page.mouse.move(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)
    await page.waitForTimeout(hold)
  }
  await page.mouse.up()
  await page.waitForTimeout(1800)
}

// 乾草卷理想线角约 34°：世界坐标中从左上向右下直拖。
await strokeWorld(-0.42, 1.78, 0.72, 1.02)
let hud = await page.locator('#hud-message').textContent()
console.log('after good stroke message:', hud)
let records = await page.evaluate(() => JSON.parse(localStorage.getItem('hasuji.records.v1') || '[]'))
let latest = records[0]
console.log('latest:', latest && { success: latest.success, score: latest.score, grade: latest.grade, beta: +latest.avgBetaDeg.toFixed(1), angle: +latest.cutAngleDeg.toFixed(1), angleErr: +latest.angleErrorDeg.toFixed(1), frames: latest.frames.length })
if (latest) {
  const fs = latest.frames
  console.log('first frames', fs.slice(0, 6).map((f) => ({ b: +f.betaDeg.toFixed(1), v: +f.speed.toFixed(1), d: +f.depth.toFixed(3) })))
  console.log('last frames', fs.slice(-6).map((f) => ({ b: +f.betaDeg.toFixed(1), v: +f.speed.toFixed(1), d: +f.depth.toFixed(3) })))
}

// 再试一个明显横拍轨迹，确认高偏差会显著变浅/失败。
await strokeWorld(-0.55, 1.34, 0.72, 1.30, 24, 18)
records = await page.evaluate(() => JSON.parse(localStorage.getItem('hasuji.records.v1') || '[]'))
latest = records[0]
console.log('horizontal/slap:', latest && { success: latest.success, score: latest.score, beta: +latest.avgBetaDeg.toFixed(1), depth: +(latest.depthReached / latest.requiredDepth).toFixed(2) })

await page.screenshot({ path: 'smoke-trial.png', fullPage: false })

for (const route of ['swords', 'review', 'exam']) {
  await page.click(`[data-route="${route}"]`)
  await page.waitForTimeout(700)
  await page.screenshot({ path: `smoke-${route}.png`, fullPage: true })
  console.log('route', route, 'title', await page.locator('h1').first().textContent())
}

if (records.length) {
  await page.click('[data-route="review"]')
  await page.waitForSelector('#beta-chart', { timeout: 5000 })
  await page.waitForTimeout(500)
}

console.log('errors:', errors.length ? `\n${errors.join('\n')}` : 'none')
await browser.close()
if (errors.length) process.exit(1)
