import { access, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';

const origin = process.env.IRON_URL || 'http://127.0.0.1:4173';
const driverPort = Number(process.env.IRON_GECKODRIVER_PORT || 4445);
const driverUrl = `http://127.0.0.1:${driverPort}`;
const gpuEnv = { ...process.env, MOZ_HEADLESS: '1', WGPU_ALLOW_UNDERLYING_NONCOMPLIANT_ADAPTER: '1' };
const findBinary = async name => {
  for (const directory of process.env.PATH.split(':')) {
    const path = join(directory, name);
    try { await access(path, constants.X_OK); return path; } catch {}
  }
  throw new Error(`${name} is not available on PATH; run this through the Justfile nix shell target`);
};
const firefox = await findBinary('firefox');
const localServer = process.env.IRON_URL ? null : spawn('npm', ['run', 'dev', '--', '--port', '4173', '--strictPort'], { stdio: 'ignore' });
const geckodriver = spawn('bifrost-gpu', ['geckodriver', '--host', '127.0.0.1', '--port', String(driverPort), '--log', 'warn'], { env: gpuEnv, stdio: 'ignore' });
let sessionId;

async function waitFor(url, child) {
  for (let i = 0; i < 120; i++) {
    if (child?.exitCode !== null && child?.exitCode !== undefined) throw new Error(`Process exited with code ${child.exitCode}`);
    if (await fetch(url).then(response => response.ok).catch(() => false)) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function webdriver(path, method = 'GET', body) {
  const response = await fetch(driverUrl + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body && JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok || data.value?.error) throw new Error(JSON.stringify(data));
  return data.value;
}

try {
  if (localServer) await waitFor(origin, localServer);
  await waitFor(`${driverUrl}/status`, geckodriver);
  const started = await webdriver('/session', 'POST', { capabilities: { alwaysMatch: {
    browserName: 'firefox',
    'moz:firefoxOptions': {
      binary: firefox,
      args: ['--headless', '--no-remote'],
      prefs: { 'dom.webgpu.enabled': true, 'dom.webgpu.wgpu-backend': 'vulkan' },
      env: { WGPU_ALLOW_UNDERLYING_NONCOMPLIANT_ADAPTER: '1' },
    },
  } } });
  sessionId = started.sessionId;
  const firefoxPid = started.capabilities['moz:processID'];
  const processEnvironment = Object.fromEntries((await readFile(`/proc/${firefoxPid}/environ`, 'utf8'))
    .split('\0').filter(value => value.startsWith('WGPU_ALLOW_') || value.startsWith('VK_DRIVER_FILES='))
    .map(value => value.split(/=(.*)/s).slice(0, 2)));
  await webdriver(`/session/${sessionId}/window/rect`, 'POST', { width: 1280, height: 720 });
  await webdriver(`/session/${sessionId}/url`, 'POST', { url: `${origin}/?renderer=webgpu&inspect=1` });
  const result = await webdriver(`/session/${sessionId}/execute/async`, 'POST', { args: [], script: `const done=arguments[arguments.length-1]; (async()=>{
    for(let i=0;i<300&&!window.ironMeadow;i++) await new Promise(r=>setTimeout(r,100));
    const appStatus=document.querySelector('#renderer-status')?.textContent??null;
    if(!navigator.gpu) return {available:false,appStatus};
    const adapter=await navigator.gpu.requestAdapter();
    if(!adapter) return {available:true,adapter:false,appStatus};
    const info=adapter.info||{};
    const adapterInfo={vendor:info.vendor,architecture:info.architecture,device:info.device,description:info.description,isFallbackAdapter:adapter.isFallbackAdapter??null};
    const device=await adapter.requestDevice();
    const source=device.createBuffer({size:4,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC});
    const readback=device.createBuffer({size:4,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
    const module=device.createShaderModule({code:'@group(0) @binding(0) var<storage,read_write> output:array<u32>; @compute @workgroup_size(1) fn main(){output[0]=1234567u;}'});
    const pipeline=device.createComputePipeline({layout:'auto',compute:{module,entryPoint:'main'}});
    const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:source}}]});
    const encoder=device.createCommandEncoder();const pass=encoder.beginComputePass();pass.setPipeline(pipeline);pass.setBindGroup(0,group);pass.dispatchWorkgroups(1);pass.end();encoder.copyBufferToBuffer(source,0,readback,0,4);device.queue.submit([encoder.finish()]);await readback.mapAsync(GPUMapMode.READ);const computeResult=new Uint32Array(readback.getMappedRange())[0];readback.unmap();device.destroy();
    let frame=null;if(window.ironMeadow?.captureFrame){const canvas=document.createElement('canvas');await window.ironMeadow.captureFrame(canvas);const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;const colors=new Set();for(let i=0;i<pixels.length;i+=16)colors.add((pixels[i]<<16)|(pixels[i+1]<<8)|pixels[i+2]);frame={width:canvas.width,height:canvas.height,colors:colors.size};}
    return {available:true,adapter:true,adapterInfo,computeResult,appRenderer:window.ironMeadow?.state?.().renderer??null,appStatus,frame,canvas:{webgpuHidden:document.querySelector('#world-webgpu')?.hidden,ply2dHidden:document.querySelector('#world')?.hidden}};
  })().then(done).catch(error=>done({error:String(error),stack:error.stack}));` });
  await mkdir('evidence/p3', { recursive: true });
  const screenshot = await webdriver(`/session/${sessionId}/screenshot`);
  await writeFile('evidence/p3/firefox-no-adapter-fallback.png', Buffer.from(screenshot, 'base64'));
  const report = { firefox: started.capabilities.browserVersion, firefoxPid, processEnvironment, result,
    screenshot: 'evidence/p3/firefox-no-adapter-fallback.png' };
  await writeFile('evidence/p3/firefox-webgpu-check.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  if (processEnvironment.WGPU_ALLOW_UNDERLYING_NONCOMPLIANT_ADAPTER !== '1' || !processEnvironment.VK_DRIVER_FILES) throw new Error('GPU environment did not reach the Firefox process');
  if (!result?.adapter || result.computeResult !== 1234567 || result.frame?.colors < 100 || !result.appRenderer?.includes('WebGPU')) {
    throw new Error('Firefox WebGPU did not qualify; inspect the reported fallback, adapter and render fields');
  }
} finally {
  if (sessionId) await webdriver(`/session/${sessionId}`, 'DELETE').catch(() => {});
  geckodriver.kill('SIGTERM');
  localServer?.kill('SIGTERM');
}
