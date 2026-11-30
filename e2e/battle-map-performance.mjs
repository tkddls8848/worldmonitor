// Run against a built personal server with populated impact data.
import { setTimeout as delay } from 'node:timers/promises';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { seedProfile, waitForMap } from '../.agents/skills/verify-worldmonitor/steps/_profile.mjs';

const evidenceDir = process.env.WM_PERF_OUTPUT ?? 'test-results/battle-map-performance';
await mkdir(evidenceDir, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: false });
try {
  for (const [name, width, height, rate, touch] of [
    ['desktop', 1600, 900, 1, false],
    ['desktop-4x', 1600, 900, 4, false],
    ['touch', 390, 844, 1, true],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height }, hasTouch: touch, isMobile: touch,
      deviceScaleFactor: touch ? 2 : 1, locale: 'ko-KR',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await seedProfile(page, { localStorage: {
      'wm-locale-explicit': 'ko',
      'worldmonitor-first-screen-mode': '"world"',
      'worldmonitor-theme': 'dark',
    } });
    await page.goto((process.env.WM_PERF_BASE ?? 'http://127.0.0.1:3000') + '/dashboard');
    const renderer = await waitForMap(page);
    await page.waitForSelector('#mapContainer[data-world-legend~="fill"]');
    await page.locator('.bm-arc-core[d]').first().waitFor({ timeout: 60_000 });
    await page.locator('.wl-switcher [aria-checked="true"]').waitFor();
    if (!touch) await page.locator('.wl-panel[data-view="ranking"]').waitFor();
    await page.evaluate(() => document.fonts.ready);
    const stage = await page.locator('.bm-map-overlay').boundingBox();
    const data = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const debug = gl?.getExtension('WEBGL_debug_renderer_info');
      return {
        gpu: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null,
        arcs: document.querySelectorAll('.bm-arc[tabindex="0"]').length,
        stories: document.querySelectorAll('.bm-story-label[visibility="visible"]').length,
      };
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate });
    await delay(1000);
    if (process.env.WM_PERF_PROFILE) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.start');
    }
    await page.evaluate(() => {
      const samples = [];
      const tasks = [];
      const started = performance.now();
      const observer = new PerformanceObserver(list => tasks.push(...list.getEntries().map(entry => entry.duration)));
      observer.observe({ type: 'longtask' });
      let last = started;
      let frame = requestAnimationFrame(function sample(now) {
        if (now > last) samples.push(now - last);
        last = now;
        frame = requestAnimationFrame(sample);
      });
      window.stopBattlePerf = () => {
        cancelAnimationFrame(frame);
        tasks.push(...observer.takeRecords().map(entry => entry.duration));
        observer.disconnect();
        samples.sort((a, b) => a - b);
        const percentile = n => samples[Math.floor((samples.length - 1) * n)];
        const framePeriod = percentile(0.1);
        return {
          durationMs: performance.now() - started,
          frames: samples.length, p50: percentile(0.5), p95: percentile(0.95), max: samples.at(-1),
          estimatedDroppedFrames: samples.reduce((sum, ms) => sum + Math.max(0, Math.round(ms / framePeriod) - 1), 0),
          longTasks: tasks,
        };
      };
    });
    const x = Math.round(stage.x + stage.width * (touch ? 0.87 : 0.73));
    const y = Math.round(stage.y + stage.height * 0.60);
    const started = performance.now();
    let gestures = 0;
    do {
      if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      else { await page.mouse.move(x, y); await page.mouse.down(); }
      for (let step = 1; step <= 22; step++) {
        const next = Math.round(x - stage.width * (touch ? 0.74 : 0.60) * step / 22);
        if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: next, y }] });
        else await page.mouse.move(next, y);
        await delay(16);
      }
      if (touch) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      else await page.mouse.up();
      await page.mouse.move(Math.round(stage.x + stage.width / 2), y);
      await page.mouse.wheel(0, gestures++ % 2 === 0 ? -150 : 150);
      await delay(140);
    } while (performance.now() - started < 10_000);
    const timings = await page.evaluate(() => window.stopBattlePerf());
    if (process.env.WM_PERF_PROFILE) {
      const { profile } = await cdp.send('Profiler.stop');
      await writeFile(join(evidenceDir, name + '.cpuprofile'), JSON.stringify(profile));
    }
    const result = { name, renderer, ...data, gestures, ...timings, errors };
    await writeFile(join(evidenceDir, name + '.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
    await context.close();
    if (name === 'desktop' && (renderer !== 'deckgl' || !data.gpu || /swiftshader|software/i.test(data.gpu) || timings.p95 > 20)) {
      throw new Error('The desktop lens perf run requires hardware DeckGL at p95 <= 20 ms');
    }
  }
} finally {
  await browser.close();
}
