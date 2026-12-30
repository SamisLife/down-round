// Opens the game in a throwaway headless Chrome. Shared by the screenshot, performance and end-to-end scripts.
import puppeteer from 'puppeteer-core';
const PATHS = {
  darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  linux: '/usr/bin/google-chrome',
  win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
};
export async function open({ url, width = 1280, height = 720, dpr = 1, touch = false, args = [] }) {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME ?? PATHS[process.platform],
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', ...args],
    defaultViewport: { width, height, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch },
  });
  process.once('exit', () => browser.process()?.kill()); // a script that stops half-way must not leave Chrome running
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' || /GL_INVALID|WebGL: too many errors/.test(m.text())) errors.push(m.text()); // a draw WebGL refuses is a hole in the picture
  });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => document.body.dataset.state !== 'loading', { timeout: 30000 });
  return {
    browser,
    page,
    errors,
    dbg: () => page.evaluate(() => window.game?.debug),
    until: (fn, timeout = 60000, ...a) => page.waitForFunction(fn, { timeout, polling: 50 }, ...a),
  };
}
