import { readFileSync } from 'node:fs';
const env = Object.fromEntries(readFileSync('.env','utf8').split('\n').filter(l=>l.includes('=')).map(l=>{const i=l.indexOf('=');return [l.slice(0,i).trim(), JSON.parse(l.slice(i+1).trim())]}));
export default async function run(page, ui) {
  const snap = await ui.snapshot();
  const user = snap.match(/@(e\d+) textbox/)?.[1];
  const boxes = [...snap.matchAll(/@(e\d+) textbox/g)].map(m=>m[1]);
  const btn = snap.match(/@(e\d+) button "Entrar"/)?.[1];
  await ui.fill(boxes[0], env.SEED_USERNAME);
  await ui.fill(boxes[1], env.SEED_PASSWORD);
  await ui.click(btn);
  await page.waitForTimeout(2000);
  const after = await ui.snapshot();
  return { url: page.url(), after };
}
