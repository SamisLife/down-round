// Re-shoots the link-preview picture. Usage: npm run dev, then node tools/share-image.mjs
import { open } from './chrome.mjs';
const g = await open({
  url: `${process.env.BASE ?? 'http://localhost:5173'}/20th?debug&autopilot&q=2`,
  width: 1200,
  height: 630,
});
await g.page.waitForFunction(() => window.game.warm && !window.game.todo.length, { timeout: 60000 });
await new Promise((r) => setTimeout(r, 1500));
await g.page.addStyleTag({ content: 'body > *:not(canvas):not(#shareSign){visibility:hidden!important}' });
await g.page.keyboard.press('w');
await g.page.evaluate(() => {
  const c = document.createElement('div');
  c.id = 'shareSign';
  c.innerHTML =
    '<div style="border:4px solid #15181b;border-radius:9px;padding:14px 22px 8px;font:900 64px/1 Overpass;color:#15181b;white-space:nowrap">Down Round</div>';
  c.style.cssText = 'position:fixed;right:34px;bottom:34px;background:#fbfcf7;border-radius:13px;padding:5px';
  document.body.append(c);
  // Only the rider: no named partners in the preview.
  for (const m of window.game.mates) m.rider.remove();
  window.game.mates = [];
  window.game.warp(12.3);
});
await new Promise((r) => setTimeout(r, 1500));
await g.page.screenshot({ path: 'public/share-20th.jpg', type: 'jpeg', quality: 84 });
await g.browser.close();
