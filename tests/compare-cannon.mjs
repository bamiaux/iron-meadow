import { chromium } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const baseline = await mkdtemp(join(tmpdir(), 'iron-meadow-p1-'));
const root = resolve('evidence/p2');
const servers = [];
let browser;
try {
  const snapshot = execFileSync('git', ['archive','eb7ae17','src','index.html','package.json','tsconfig.json']);
  execFileSync('tar', ['-xf','-','-C',baseline], {input:snapshot});
  await symlink(resolve('node_modules'), join(baseline,'node_modules'));
  const entry = join(baseline,'src/main.ts');
  const source = await readFile(entry,'utf8');
  const marker = 'state, clock: () => sim.tick, terrain: query,';
  if (!source.includes(marker)) throw new Error('Baseline inspection hook changed');
  await writeFile(entry, source.replace(marker, marker + `
    turretAt(angle, x, y, zoom) {
      sim.pose.turret = sim.previous.turret = angle;
      Object.assign(camera, { x,y,zoom,follow: false });
      render(1);
    },`));
  for (const [cwd,port] of [[baseline,4184],[process.cwd(),4185]]) {
    servers.push(spawn(process.execPath,[resolve('node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port',String(port),'--strictPort'],
      {cwd,stdio:'inherit'}));
    for (let i=0;i<80;i++) {
      if (await fetch('http://127.0.0.1:' + port).then(r=>r.ok).catch(()=>false)) break;
      await new Promise(resolve=>setTimeout(resolve,125));
    }
  }
  await mkdir(root,{recursive:true});
  browser = await chromium.launch({executablePath:process.env.IRON_CHROMIUM});
  const comparisons = [];
  for (const [label,port,prefer] of [['P1',4184,false], ['P2 auto planes',4185,false], ['P2 stable XY',4185,true]]) {
    const page = await browser.newPage({viewport:{width:1280,height:720}});
    await page.goto('http://127.0.0.1:' + port + '/?inspect=1&paused=1');
    await page.waitForFunction(()=>window.ironMeadow);
    const metrics = await page.evaluate(prefer => {
      const game = window.ironMeadow, canvas = document.querySelector('#world'), pose = game.state();
      const ctx = canvas.getContext('2d');
      const tests = [];
      for (const zoom of [.9,1.35,1.72]) {
        const counts = [];
        for (let f=0;f<50;f++) {
          const yaw = -.74 + f * .007;
          game.turretAt(yaw,868,859,zoom,prefer);
          const scale = 1.11 * zoom;
          const ox = Math.round(320 - 868 * scale), oy = Math.round(180 - 859 * .64 * scale);
          const hx = pose.x * scale + ox, hy = (pose.y * .64 - (pose.z + 20)) * scale + oy;
          const dx = Math.cos(yaw) * scale, dy = Math.sin(yaw) * scale * .64;
          const x = Math.floor(hx + dx * 14 - 5), y = Math.floor(hy + dy * 38 - 5);
          const w = Math.ceil(dx * 24 + 10), h = Math.ceil(-dy * 24 + 10);
          const pixels = ctx.getImageData(x,y,w,h).data;
          let count = 0;
          for (let i=0;i<pixels.length;i+=4) if (pixels[i] < 128 && pixels[i+1] > 170 && pixels[i+2] > 185) count++;
          counts.push(count);
        }
        let change = 0;
        for (let i=1;i<counts.length;i++) change += Math.abs(counts[i]-counts[i-1]);
        const mean = counts.reduce((a,b)=>a+b,0)/counts.length;
        tests.push({zoom, mean, frameAreaChangePercent:100 * change / (counts.length-1) / Math.max(1,mean), counts});
      }
      game.turretAt(-.59,868,859,1.5,prefer);
      return tests;
    },prefer);
    if (label !== 'P2 auto planes') await page.screenshot({path:join(root,label === 'P1' ? 'cannon-p1.png' : 'cannon-p2.png')});
    comparisons.push({label,metrics});
    await page.close();
  }
  await writeFile(join(root,'cannon-comparison.json'),JSON.stringify(comparisons,null,2) + '\n');
  console.log(comparisons.map(t=>[t.label,t.metrics.map(q=>q.frameAreaChangePercent.toFixed(2))]));
} finally {
  await browser?.close();
  for (const server of servers) server.kill();
  await rm(baseline,{recursive:true,force:true});
}
