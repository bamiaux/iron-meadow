import type { Volume } from 'ply2d';
import { LEAF_COLORS, Lighting } from './lighting';
import { clamp, hash, TAU } from './math';
import { sceneryModels, vehicleAnimation, vehicleModels, type ScenerySprite } from './models';
import { EXHAUST, PARTICLE_STRIDE, Simulation, SPRAY } from './simulation';
import type { Pose } from './simulation';
import { VEGETATION_HEIGHT, VEGETATION_WIDTH, windX } from './vegetation';
import { ATLAS_H, ATLAS_TOP, BLADE_STRIDE, GRASS as GRASS_MATERIAL, DIRT, MUD, SOIL, WATER, World, WORLD_H, WORLD_W, groundPalette } from './world';
import type { Camera, Metrics } from './renderer';
import type { SurfaceSample } from './surface-sample';

type GpuBuffer = { destroy(): void; mapAsync(mode: number): Promise<void>; getMappedRange(): ArrayBuffer; unmap(): void };
type GpuTexture = { createView(): unknown; destroy(): void };
type GpuPass = {
  setPipeline(pipeline: unknown): void; setBindGroup(index: number, group: unknown): void;
  setVertexBuffer(index: number, buffer: GpuBuffer): void; setIndexBuffer(buffer: GpuBuffer, format: string): void;
  draw(vertices: number, instances?: number, firstVertex?: number, firstInstance?: number): void;
  drawIndexed(indices: number, instances?: number, firstIndex?: number): void; end(): void;
};
type GpuPipeline = { getBindGroupLayout(index: number): unknown };
type GpuDevice = {
  queue: { writeBuffer(buffer: GpuBuffer, offset: number, data: ArrayBufferView): void;
    writeTexture(dst: object, data: ArrayBufferView, layout: object, size: object): void; submit(commands: unknown[]): void };
  features?: { has(feature: string): boolean };
  lost: Promise<{ message: string }>;
  addEventListener(type: 'uncapturederror', listener: (event: Event & { error: { message: string } }) => void): void;
  createBuffer(desc: object): GpuBuffer; createTexture(desc: object): GpuTexture; createQuerySet(desc: object): { destroy(): void };
  createSampler(desc: object): unknown; createShaderModule(desc: { code: string }): unknown;
  createRenderPipeline(desc: object): GpuPipeline; createBindGroup(desc: object): unknown;
  createCommandEncoder(): { beginRenderPass(desc: object): GpuPass;
    resolveQuerySet(querySet: unknown, first: number, count: number, buffer: GpuBuffer, offset: number): void;
    copyBufferToBuffer(source: GpuBuffer, sourceOffset: number, destination: GpuBuffer, destinationOffset: number, size: number): void;
    copyTextureToBuffer(source: object, destination: object, size: object): void; finish(): unknown };
  destroy(): void;
};
type GpuAdapter = { info?: { description?: string; device?: string; vendor?: string; architecture?: string };
  features?: { has(feature: string): boolean }; requestDevice(desc?: object): Promise<GpuDevice> };
type GpuContext = { configure(desc: object): void; getCurrentTexture(): GpuTexture };
type GpuApi = { requestAdapter(): Promise<GpuAdapter | null>; getPreferredCanvasFormat(): string };

const BUFFER = { mapRead: 1, copyDst: 8, index: 16, vertex: 32, uniform: 64, storage: 128, queryResolve: 512, copySrc: 4 };
const TEXTURE = { copySrc: 1, copyDst: 2, textureBinding: 4, render: 16 };
const FLOATS_PER_VERTEX = 10;
const VERTEX_BYTES = FLOATS_PER_VERTEX * 4;
const TERRAIN_STEP = 4;
const GRID_W = WORLD_W / TERRAIN_STEP + 1;
const GRID_H = WORLD_H / TERRAIN_STEP + 1;
const GRASS_BYTES = 32;
const TRACK_W = 256;
const TRACK_H = 128;
const WAVE_W = WORLD_W / 4;
const WAVE_H = WORLD_H / 4;
const WAVE_ROW = 512;
type GrassChunk = { start: number; count: number; revision: number };
type ActorMeshRange = { first: number; count: number };
type ActorFace = readonly [number, number, number, readonly (readonly [number, number, number])[]];
const ACTOR_FACES: ActorFace[] = [
  [1,0,0,[[.5,-.5,-.5],[.5,.5,-.5],[.5,.5,.5],[.5,-.5,.5]]], [-1,0,0,[[-.5,-.5,.5],[-.5,.5,.5],[-.5,.5,-.5],[-.5,-.5,-.5]]],
  [0,1,0,[[-.5,.5,-.5],[-.5,.5,.5],[.5,.5,.5],[.5,.5,-.5]]], [0,-1,0,[[.5,-.5,-.5],[.5,-.5,.5],[-.5,-.5,.5],[-.5,-.5,-.5]]],
  [0,0,1,[[-.5,-.5,.5],[.5,-.5,.5],[.5,.5,.5],[-.5,.5,.5]]], [0,0,-1,[[-.5,.5,-.5],[.5,.5,-.5],[.5,-.5,-.5],[-.5,-.5,-.5]]],
];
const ACTOR_ORDER = [0,1,2,0,2,3];
const MESH = `
struct U { cameraX:f32, cameraY:f32, scale:f32, squash:f32, lift:f32, depthY:f32, depthZ:f32, width:f32,
  height:f32, red:f32, green:f32, blue:f32, lightX:f32, lightY:f32, lightZ:f32, time:f32,
  effects:f32, viewL:f32, viewT:f32, viewW:f32, viewH:f32, vegetationWidth:f32, vegetationHeight:f32, tick:f32, charge:f32, brake:f32 }
struct ActorTransform { x:vec4f, y:vec4f, z:vec4f }
@group(0) @binding(0) var<uniform> u:U;
@group(0) @binding(1) var waves:texture_2d<f32>;
@group(0) @binding(2) var<storage,read> actorTransforms:array<ActorTransform>;
struct In { @location(0) p:vec3f, @location(1) c:vec3f, @location(2) n:vec3f, @location(3) tag:f32 }
struct Out { @builtin(position) clip:vec4f, @location(0) c:vec3f, @location(1) n:vec3f,
  @location(2) p:vec3f, @location(3) tag:f32 }
@vertex fn vs(v:In,@builtin(instance_index) instance:u32)->Out {
 var p=v.p; var n=v.n;
 if v.tag>1.5 && v.tag<2.5 {
   let cell=clamp(vec2i(p.xy*.25),vec2i(0),vec2i(${WAVE_W - 1},${WAVE_H - 1}));
   p.z+=textureLoad(waves,cell,0).r*.52;
 }
 if v.tag>3.5 {
   let t=actorTransforms[instance];
   p=vec3f(dot(t.x.xyz,p)+t.x.w,dot(t.y.xyz,p)+t.y.w,dot(t.z.xyz,p)+t.z.w);
   n=vec3f(dot(t.x.xyz,n),dot(t.y.xyz,n),dot(t.z.xyz,n));
 }
 let sx=(p.x-u.cameraX)*u.scale+u.width*.5;
 let sy=((p.y-u.cameraY)*u.squash-p.z*u.lift)*u.scale+u.height*.5;
 let depth=p.y*u.depthY+p.z*u.depthZ;
 let near=u.cameraY*u.depthY;
 var o:Out;
 o.clip=vec4f(sx/u.width*2.0-1.0,1.0-sy/u.height*2.0,clamp(.5-(depth-near)/1150.0,0.0,1.0),1.0);
 o.c=v.c; o.n=n; o.p=p; o.tag=v.tag; return o;
}
@fragment fn fs(i:Out)->@location(0) vec4f {
 if i.tag>2.5 && i.tag<3.5 { return vec4f(i.c,1.0); }
 let n=normalize(i.n); let d=max(0.0,dot(n,normalize(vec3f(u.lightX,u.lightY,u.lightZ))));
 if i.tag>3.5 {
   let code=u32(i.tag-4.0); let mat=code%4u; let emissive=code>=4u;
   if emissive {
     let glow=select(.78,1.0,u.charge>.82);
     return vec4f(clamp(i.c*vec3f(u.red,u.green,u.blue)*glow+vec3f(.04,.05,.07),vec3f(0.0),vec3f(1.0)),1.0);
   }
   let ndl=dot(n,normalize(vec3f(u.lightX,u.lightY,u.lightZ)));
   var ramp=.72;
   if ndl>.57 { ramp=1.12; } else if ndl>.12 { ramp=.96; } else if ndl>-.32 { ramp=.78; } else { ramp=.61; }
   let half=normalize(normalize(vec3f(u.lightX,u.lightY,u.lightZ))+normalize(vec3f(0.0,-.55,.84)));
   let spec=pow(max(0.0,dot(n,half)),select(18.0,28.0,mat==2u))*select(0.0,.22,mat==2u || mat==3u);
   let shade=i.c*vec3f(u.red,u.green,u.blue)*ramp+vec3f(.025,.034,.052)+spec;
   return vec4f(clamp(shade,vec3f(0.0),vec3f(1.0)),1.0);
 }
 var f=.67+d*.42;
 if i.tag>1.5 { let ripple=sin(i.p.x*.23+i.p.y*.12-u.time*5.0)*sin(i.p.y*.17-u.time*3.1);
   let flow=sin(i.p.x*.07+i.p.y*.16-u.time*2.0)*.05; f+=ripple*.12+flow; }
 let cell=vec2i(floor(i.p.xy*.25)); let noise=f32((cell.x ^ cell.y)&3)*.008;
 let rgb=clamp(i.c*vec3f(u.red,u.green,u.blue)*f+vec3f(.025,.034,.052)+noise,vec3f(0.0),vec3f(1.0));
 return vec4f(rgb,1.0);
}`;

const SPRITES = `
struct U { cameraX:f32, cameraY:f32, scale:f32, squash:f32, lift:f32, depthY:f32, depthZ:f32, width:f32,
  height:f32, red:f32, green:f32, blue:f32, lightX:f32, lightY:f32, lightZ:f32, time:f32 }
@group(0) @binding(0) var<uniform> u:U;
@group(1) @binding(0) var colors:texture_2d<f32>;
@group(1) @binding(1) var normals:texture_2d<f32>;
@group(1) @binding(2) var depths:texture_2d<f32>;
struct In { @location(0) screen:vec2f, @location(1) uv:vec2f, @location(2) base:f32, @location(3) size:f32,
  @location(4) sway:f32, @location(5) rootY:f32, @location(6) height:f32 }
struct Out { @builtin(position) clip:vec4f, @location(0) uv:vec2f, @location(1) base:f32, @location(2) size:f32 }
@vertex fn vs(v:In)->Out {
 let rise=pow(clamp((v.rootY-v.screen.y)/max(v.height,1.0),0.0,1.0),1.22);
 let sx=v.screen.x+v.sway*rise;
 var o:Out; o.clip=vec4f(sx/u.width*2.0-1.0,1.0-v.screen.y/u.height*2.0,.5,1.0);
 o.uv=v.uv; o.base=v.base; o.size=v.size; return o;
}
struct Frag { @location(0) color:vec4f, @builtin(frag_depth) depth:f32 }
@fragment fn fs(i:Out)->Frag {
 let p=vec2i(i.uv); let c=textureLoad(colors,p,0); if c.a<.5 { discard; }
 let packed=textureLoad(normals,p,0).rgb*2.0-1.0;
 let d=max(0.0,dot(normalize(packed),normalize(vec3f(u.lightX,u.lightY,u.lightZ))));
 let z=textureLoad(depths,p,0).r;
 let depth=i.base+z*i.size; let near=u.cameraY*u.depthY;
 let rgb=clamp(c.rgb*vec3f(u.red,u.green,u.blue)*(.71+d*.37)+vec3f(.02,.025,.038),vec3f(0.0),vec3f(1.0));
 var o:Frag; o.color=vec4f(rgb,1.0); o.depth=clamp(.5-(depth-near)/1150.0,0.0,1.0); return o;
}`;

const GRASS = `
struct U { cameraX:f32, cameraY:f32, scale:f32, squash:f32, lift:f32, depthY:f32, depthZ:f32, width:f32,
  height:f32, red:f32, green:f32, blue:f32, lightX:f32, lightY:f32, lightZ:f32, time:f32, effects:f32,
  viewL:f32, viewT:f32, viewW:f32, viewH:f32, vegetationWidth:f32, vegetationHeight:f32, tick:f32 }
@group(0) @binding(0) var<uniform> u:U;
@group(0) @binding(1) var<storage,read> vegetation:array<vec4f>;
@group(0) @binding(2) var tracks:texture_2d<f32>;
struct In { @location(0) base:vec4f, @location(1) color:vec4f, @location(2) seed:u32,
  @location(3) flower:u32, @location(4) damage:f32 }
struct Out { @builtin(position) clip:vec4f, @location(0) color:vec3f }
fn vegetationAt(p:vec2f)->vec3f {
 let grid=clamp(p/8.0,vec2f(0.0),vec2f(u.vegetationWidth-2.0,u.vegetationHeight-2.0));
 let cell=vec2u(floor(grid)); let f=fract(grid);
 let w=u32(u.vegetationWidth); let a=vegetation[cell.x+cell.y*w].xyz;
 let b=vegetation[cell.x+1u+cell.y*w].xyz; let c=vegetation[cell.x+(cell.y+1u)*w].xyz;
 let d=vegetation[cell.x+1u+(cell.y+1u)*w].xyz;
 return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
}
fn wind(x:f32,y:f32)->vec2f {
 let carrier=sin(x*5.2+y*2.9-u.time*350.0);
 let gust=.16+pow(max(0.0,carrier),2.0)*.51;
 let cross=sin(x*-7.3+y*13.9-u.time*146.0);
 let breeze=gust+cross*.083+sin(x*1.8-y*3.2+u.time*43.0)*.12;
 return vec2f(breeze,sin(x*-7.3+y*13.9-u.time*146.0)*.095);
}
@vertex fn vs(v:In,@builtin(vertex_index) vertex:u32)->Out {
 let x=v.base.x; let y=v.base.y; let h=v.base.w; let seed=f32(v.seed);
 var bend=vec2f((seed/2048.0-.45)*h*.54,(seed/2048.0-.47)*h*.25);
 var squash=1.0-v.damage*.82; var motion=vec3f(0.0);
 if u.effects>.5 {
   let breeze=wind(x,y); let stem=.8+f32(v.seed%419u)*.0011;
   let flutter=sin(u.time*276.0*(1.0+f32(v.seed%7u)*.064)+seed+x*12.0-y*4.0)*.084;
   motion=vegetationAt(vec2f(x,y));
   bend+=vec2f((breeze.x*stem+flutter)*h+motion.x*stem,(breeze.x*.31+breeze.y)*h+motion.y*stem);
   squash*=1.0-motion.z*.89;
   let uv=clamp((vec2f(x,y)-vec2f(u.viewL,u.viewT))/vec2f(u.viewW,u.viewH),vec2f(0.0),vec2f(.9999));
   let trail=textureLoad(tracks,vec2i(uv*vec2f(${TRACK_W}.0,${TRACK_H}.0)),0);
   let age=trail.r*255.0+trail.g*65280.0;
   let press=trail.a*exp(-age*.00184)*(.69+trail.b*255.0*.0012);
   squash*=1.0-press*.98; bend+=vec2f(press*h*.48,press*h*.26);
 }
 let height=h*squash; let width=vec2f(cos(seed*.043),sin(seed*.043))*.48;
 let root=vec3f(x,y,v.base.z); let tip=vec3f(x+bend.x,y+bend.y,v.base.z+height);
 let blade=array<vec3f,6>(root.xyz+vec3f(width,0.0),root.xyz-vec3f(width,0.0),tip,
   root.xyz-vec3f(width,0.0),tip,tip+vec3f(width*.55,0.0));
 let petal=array<vec3f,6>(tip+vec3f(-1.1,0.0,0.0),tip+vec3f(0.0,-1.1,0.0),tip+vec3f(1.1,0.0,0.0),
   tip+vec3f(-1.1,0.0,0.0),tip+vec3f(1.1,0.0,0.0),tip+vec3f(0.0,1.1,0.0));
 let p=select(blade[vertex%6u],petal[vertex%6u],vertex>=6u);
 let sx=floor((p.x-u.cameraX)*u.scale+u.width*.5)+.5;
 let sy=floor(((p.y-u.cameraY)*u.squash-p.z*u.lift)*u.scale+u.height*.5)+.5;
 let depth=p.y*u.depthY+p.z*u.depthZ; let near=u.cameraY*u.depthY;
 var color=v.color.rgb*(.62+max(0.0,dot(vec3f(0.0,0.0,1.0),normalize(vec3f(u.lightX,u.lightY,u.lightZ))))*.48);
 if vertex>=6u {
   if v.flower==1u { color=vec3f(246.0,226.0,179.0)/255.0; }
   else if v.flower==2u { color=vec3f(238.0,103.0,169.0)/255.0; }
   else { color=vec3f(157.0,113.0,233.0)/255.0; }
 }
 var out:Out;
 out.clip=vec4f(sx/u.width*2.0-1.0,1.0-sy/u.height*2.0,clamp(.5-(depth-near)/1150.0,0.0,1.0),1.0);
 if v.damage>.91 || (vertex>=6u && v.flower==0u) || height<.15 { out.clip=vec4f(2.0,2.0,2.0,1.0); }
 out.color=color*vec3f(u.red,u.green,u.blue); return out;
}
@fragment fn fs(i:Out)->@location(0) vec4f { return vec4f(i.color,1.0); }`;

export interface WebGpuResult { renderer?: WebGpuRenderer; reason?: string; adapter?: string }

export class WebGpuRenderer {
  readonly lighting = new Lighting();
  readonly metrics: Metrics = { vehicle: 0, vegetation: 0, terrain: 0, water: 0, lighting: 0, grass: 0, effects: 0, render: 0 };
  width = 640;
  height = 360;
  readonly beam = new Uint8Array(0);
  sprites: ScenerySprite[];
  private readonly models = vehicleModels();
  private readonly device: GpuDevice;
  private readonly context: GpuContext;
  private readonly format: string;
  private readonly world: World;
  private readonly uniformData = new Float32Array(32);
  private readonly uniformBuffer: GpuBuffer;
  private readonly actorMeshes = new Map<Volume, ActorMeshRange>();
  private readonly actorMeshBuffer: GpuBuffer;
  private readonly actorTransformBuffer: GpuBuffer;
  private readonly actorTransformData = new Float32Array(24 * 12);
  private readonly terrainBuffer: GpuBuffer;
  private readonly terrainIndex: GpuBuffer;
  private readonly meshPipeline: GpuPipeline;
  private readonly spritePipeline: GpuPipeline;
  private readonly grassPipeline: GpuPipeline;
  private readonly meshGroup: unknown;
  private readonly spriteCameraGroup: unknown;
  private spriteGroup: unknown;
  private readonly grassGroup: unknown;
  private readonly spriteBuffer: GpuBuffer;
  private readonly grassBuffer: GpuBuffer;
  private readonly grassChunks: GrassChunk[];
  private readonly vegetationBuffer: GpuBuffer;
  private readonly vegetationData: Float32Array;
  private readonly trackTexture: GpuTexture;
  private readonly trackData = new Uint8Array(TRACK_W * TRACK_H * 4);
  private readonly waveTexture: GpuTexture;
  private readonly waveData: Float32Array;
  private readonly grassData: Float32Array;
  private readonly grassWords: Uint32Array;
  private terrainDepth: GpuTexture;
  private paletteAtlas!: GpuTexture;
  private normalAtlas!: GpuTexture;
  private depthAtlas!: GpuTexture;
  private terrainData: Float32Array;
  private minTerrainZ = Infinity;
  private maxTerrainZ = -Infinity;
  private actorBuffer: GpuBuffer;
  private actorCapacity = 8 * 1024 * 1024;
  private actorMeshBytes = 0;
  private spriteAtlasBytes = 0;
  private readonly timestampQuery: { destroy(): void } | null;
  private readonly timestampResolve: GpuBuffer | null;
  private readonly timestampReadbacks: { buffer: GpuBuffer; busy: boolean }[];
  private timestampCursor = 0;
  private captureBuffer: GpuBuffer | null = null;
  private captureBytesPerRow = 0;
  private currentTexture: GpuTexture | null = null;
  gpuTime: number | null = null;
  private scale = 1.11;
  private ox = 0;
  private oy = 0;
  private _viewL = 0;
  private _viewR = WORLD_W;
  private _viewT = 0;
  private _viewB = WORLD_H;
  private surfaceRevision = -1;
  private resolution = 1;
  backend = 'WebGPU';
  rendererStatus = 'WebGPU';

  private constructor(private readonly canvas: HTMLCanvasElement, world: World, device: GpuDevice, context: GpuContext, format: string,
    adapter: string, onDeviceLost: (reason: string) => void) {
    this.world = world; this.device = device; this.context = context; this.format = format;
    this.sprites = sceneryModels(world.projection);
    this.canvas.width = this.width; this.canvas.height = this.height;
    this.context.configure({ device, format, alphaMode: 'opaque', usage: TEXTURE.render | TEXTURE.copySrc });
    this.uniformBuffer = device.createBuffer({ size: this.uniformData.byteLength, usage: BUFFER.uniform | BUFFER.copyDst });
    this.waveTexture = this.texture(WAVE_W, WAVE_H, 'r32float');
    this.waveData = new Float32Array(WAVE_ROW * WAVE_H);
    const actorVertices = this.buildActorGeometry();
    this.actorMeshBytes = actorVertices.byteLength;
    this.actorMeshBuffer = device.createBuffer({ size: actorVertices.byteLength, usage: BUFFER.vertex | BUFFER.copyDst });
    device.queue.writeBuffer(this.actorMeshBuffer, 0, actorVertices);
    this.actorTransformBuffer = device.createBuffer({ size: this.actorTransformData.byteLength, usage: BUFFER.storage | BUFFER.copyDst });
    this.meshPipeline = this.makeMeshPipeline();
    this.meshGroup = device.createBindGroup({ layout: this.meshPipeline.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: this.uniformBuffer } },
      { binding: 1, resource: this.waveTexture.createView() },
      { binding: 2, resource: { buffer: this.actorTransformBuffer } },
    ] });
    this.spritePipeline = this.makeSpritePipeline();
    this.spriteCameraGroup = device.createBindGroup({ layout: this.spritePipeline.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: this.uniformBuffer } },
    ] });
    this.uploadSpriteAtlas();
    this.grassPipeline = this.makeGrassPipeline();
    this.vegetationData = new Float32Array(VEGETATION_WIDTH * VEGETATION_HEIGHT * 4);
    this.vegetationBuffer = device.createBuffer({ size: this.vegetationData.byteLength, usage: BUFFER.storage | BUFFER.copyDst });
    this.trackTexture = this.texture(TRACK_W, TRACK_H, 'rgba8unorm');
    const grassLayout = this.grassPipeline.getBindGroupLayout(0);
    this.grassGroup = device.createBindGroup({ layout: grassLayout, entries: [
      { binding: 0, resource: { buffer: this.uniformBuffer } },
      { binding: 1, resource: { buffer: this.vegetationBuffer } },
      { binding: 2, resource: this.trackTexture.createView() },
    ] });
    this.spriteBuffer = device.createBuffer({ size: 1024 * 1024, usage: BUFFER.vertex | BUFFER.copyDst });
    const grassCount = world.chunks.reduce((count, chunk) => count + chunk.blades.length / BLADE_STRIDE, 0);
    this.grassData = new Float32Array(grassCount * 8);
    this.grassWords = new Uint32Array(this.grassData.buffer);
    let grassStart = 0;
    this.grassChunks = world.chunks.map(chunk => {
      const count = chunk.blades.length / BLADE_STRIDE;
      this.writeGrassInstances(this.grassData, this.grassWords, grassStart, chunk.blades);
      const result = { start: grassStart, count, revision: chunk.revision };
      grassStart += count;
      return result;
    });
    this.grassBuffer = device.createBuffer({ size: this.grassData.byteLength, usage: BUFFER.vertex | BUFFER.copyDst });
    device.queue.writeBuffer(this.grassBuffer, 0, this.grassData);
    this.terrainData = this.buildTerrain();
    this.terrainBuffer = device.createBuffer({ size: this.terrainData.byteLength, usage: BUFFER.vertex | BUFFER.copyDst });
    device.queue.writeBuffer(this.terrainBuffer, 0, this.terrainData);
    const indices = new Uint32Array((GRID_W - 1) * (GRID_H - 1) * 6);
    let k = 0;
    for (let y = 0; y < GRID_H - 1; y++) for (let x = 0; x < GRID_W - 1; x++) {
      const i = y * GRID_W + x;
      indices.set([i, i + GRID_W, i + 1, i + 1, i + GRID_W, i + GRID_W + 1], k); k += 6;
    }
    this.terrainIndex = device.createBuffer({ size: indices.byteLength, usage: BUFFER.index | BUFFER.copyDst });
    device.queue.writeBuffer(this.terrainIndex, 0, indices);
    this.terrainDepth = this.texture(this.width, this.height, 'depth24plus', TEXTURE.render);
    this.actorBuffer = device.createBuffer({ size: this.actorCapacity, usage: BUFFER.vertex | BUFFER.copyDst });
    if (device.features?.has('timestamp-query')) {
      this.timestampQuery = device.createQuerySet({ type: 'timestamp', count: 2 });
      this.timestampResolve = device.createBuffer({ size: 16, usage: BUFFER.queryResolve | BUFFER.copySrc });
      this.timestampReadbacks = Array.from({ length: 3 }, () => ({
        buffer: device.createBuffer({ size: 16, usage: BUFFER.mapRead | BUFFER.copyDst }), busy: false,
      }));
    } else {
      this.timestampQuery = null; this.timestampResolve = null; this.timestampReadbacks = [];
    }
    this.surfaceRevision = world.surfaceRevision;
    device.lost.then(info => onDeviceLost(info.message || 'WebGPU device was lost'));
    device.addEventListener('uncapturederror', event => onDeviceLost(event.error.message || 'WebGPU validation failed'));
    this.rendererStatus = `${adapter} · WebGPU`;
  }

  static async create(canvas: HTMLCanvasElement, world: World, onDeviceLost: (reason: string) => void): Promise<WebGpuResult> {
    const gpu = (navigator as Navigator & { gpu?: GpuApi }).gpu;
    if (!gpu) return { reason: 'WebGPU is unavailable in this browser' };
    try {
      const adapter = await gpu.requestAdapter();
      if (!adapter) return { reason: 'No WebGPU adapter is available' };
      const info = adapter.info;
      const adapterName = [info?.vendor, info?.architecture, info?.device, info?.description].filter(Boolean).join(' ').trim() || 'Adapter details unavailable';
      const timestampQuery = adapter.features?.has('timestamp-query') ?? false;
      const device = await adapter.requestDevice({ requiredFeatures: timestampQuery ? ['timestamp-query'] : [] });
      const context = (canvas as HTMLCanvasElement & { getContext(id: 'webgpu'): GpuContext | null }).getContext('webgpu');
      if (!context) { device.destroy(); return { reason: 'The browser could not create a WebGPU canvas context' }; }
      try { return { renderer: new WebGpuRenderer(canvas, world, device, context, gpu.getPreferredCanvasFormat(), adapterName, onDeviceLost), adapter: adapterName }; }
      catch (error) { device.destroy(); return { reason: error instanceof Error ? error.message : String(error) }; }
    } catch (error) { return { reason: error instanceof Error ? error.message : String(error) }; }
  }

  private makeMeshPipeline() {
    const module = this.device.createShaderModule({ code: MESH });
    return this.device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'vs', buffers: [{ arrayStride: VERTEX_BYTES, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' },
      { shaderLocation: 2, offset: 24, format: 'float32x3' }, { shaderLocation: 3, offset: 36, format: 'float32' },
    ] }] }, fragment: { module, entryPoint: 'fs', targets: [{ format: this.format }] }, primitive: { topology: 'triangle-list' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' } }) as GpuPipeline;
  }

  private makeSpritePipeline() {
    const module = this.device.createShaderModule({ code: SPRITES });
    return this.device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'vs', buffers: [{ arrayStride: 36, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x2' }, { shaderLocation: 1, offset: 8, format: 'float32x2' },
      { shaderLocation: 2, offset: 16, format: 'float32' }, { shaderLocation: 3, offset: 20, format: 'float32' },
      { shaderLocation: 4, offset: 24, format: 'float32' }, { shaderLocation: 5, offset: 28, format: 'float32' },
      { shaderLocation: 6, offset: 32, format: 'float32' },
    ] }] }, fragment: { module, entryPoint: 'fs', targets: [{ format: this.format }] }, primitive: { topology: 'triangle-list' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' } }) as GpuPipeline;
  }

  private makeGrassPipeline() {
    const module = this.device.createShaderModule({ code: GRASS });
    return this.device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'vs', buffers: [{ arrayStride: GRASS_BYTES,
      stepMode: 'instance', attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'unorm8x4' },
        { shaderLocation: 2, offset: 20, format: 'uint32' }, { shaderLocation: 3, offset: 24, format: 'uint32' },
        { shaderLocation: 4, offset: 28, format: 'float32' },
      ] }] }, fragment: { module, entryPoint: 'fs', targets: [{ format: this.format }] }, primitive: { topology: 'triangle-list' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' } }) as GpuPipeline;
  }

  private writeGrassInstances(floats: Float32Array, words: Uint32Array, start: number, blades: Float32Array) {
    for (let source = 0; source < blades.length; source += BLADE_STRIDE) {
      const target = (start + source / BLADE_STRIDE) * 8;
      const palette = LEAF_COLORS[clamp(blades[source + 4] | 0, 0, LEAF_COLORS.length - 1)];
      floats[target] = blades[source]; floats[target + 1] = blades[source + 1];
      floats[target + 2] = blades[source + 2]; floats[target + 3] = blades[source + 3];
      words[target + 4] = (palette[0] | (palette[1] << 8) | (palette[2] << 16) | 0xff000000) >>> 0;
      words[target + 5] = blades[source + 6] >>> 0;
      words[target + 6] = blades[source + 5] >>> 0;
      floats[target + 7] = blades[source + 7];
    }
  }

  private texture(width: number, height: number, format: string, usage = TEXTURE.copyDst | TEXTURE.textureBinding) {
    return this.device.createTexture({ size: { width, height }, format, usage });
  }

  private makeAtlas(sprites: ScenerySprite[]) {
    const rowHeights = Array.from({ length: 7 }, (_, row) => Math.max(...sprites.slice(row * 3, row * 3 + 3).map(s => s.height)));
    const offsets = [0]; for (const height of rowHeights) offsets.push(offsets[offsets.length - 1] + height);
    const height = offsets[7];
    const color = new Uint8Array(256 * height * 4), normal = new Uint8Array(color.length), depth = new Float32Array(256 * height);
    for (let index = 0; index < sprites.length; index++) {
      const sprite = sprites[index], ox = (index % 3) * 84, oy = offsets[(index / 3) | 0];
      for (let y = 0; y < sprite.height; y++) for (let x = 0; x < sprite.width; x++) {
        const source = x + y * sprite.width, target = ox + x + (oy + y) * 256, c = sprite.color[source], n = sprite.normal[source];
        color.set([c & 255, (c >>> 8) & 255, (c >>> 16) & 255, c ? 255 : 0], target * 4);
        normal.set([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, 255], target * 4);
        depth[target] = sprite.depth[source];
      }
    }
    return { color, normal, depth, height, offsets };
  }

  private uploadSpriteAtlas() {
    const atlas = this.makeAtlas(this.sprites);
    this.paletteAtlas?.destroy(); this.normalAtlas?.destroy(); this.depthAtlas?.destroy();
    this.paletteAtlas = this.texture(256, atlas.height, 'rgba8unorm');
    this.normalAtlas = this.texture(256, atlas.height, 'rgba8unorm');
    this.depthAtlas = this.texture(256, atlas.height, 'r32float');
    this.spriteAtlasBytes = 256 * atlas.height * 12;
    this.device.queue.writeTexture({ texture: this.paletteAtlas }, atlas.color, { bytesPerRow: 1024 }, { width: 256, height: atlas.height });
    this.device.queue.writeTexture({ texture: this.normalAtlas }, atlas.normal, { bytesPerRow: 1024 }, { width: 256, height: atlas.height });
    this.device.queue.writeTexture({ texture: this.depthAtlas }, atlas.depth, { bytesPerRow: 1024 }, { width: 256, height: atlas.height });
    this.spriteGroup = this.device.createBindGroup({ layout: this.spritePipeline.getBindGroupLayout(1), entries: [
      { binding: 0, resource: this.paletteAtlas.createView() },
      { binding: 1, resource: this.normalAtlas.createView() },
      { binding: 2, resource: this.depthAtlas.createView() },
    ] });
  }

  private buildActorGeometry() {
    const models = this.models;
    const volumes = [models.hull, ...models.tracks, models.lamps, models.turret, models.gun, models.radar, models.antenna,
      models.fan, ...models.statusLights, models.brakeLights];
    const values: number[] = [];
    for (const volume of volumes) {
      if (this.actorMeshes.has(volume)) continue;
      const first = values.length / FLOATS_PER_VERTEX;
      this.writeActorVolume(values, volume);
      this.actorMeshes.set(volume, { first, count: values.length / FLOATS_PER_VERTEX - first });
    }
    return Float32Array.from(values);
  }

  private writeActorVolume(out: number[], volume: Volume) {
    const { rgb, voxId, norm, mat, emi, surf, w, l, h, strideZ } = volume;
    for (let n = 0; n < surf.count; n++) {
      const id = surf.vi[n], x = surf.x[n], y = surf.y[n], z = surf.z[n], pal = id * 3;
      const color = [rgb[pal] / 255, rgb[pal + 1] / 255, rgb[pal + 2] / 255];
      const normal = [norm[pal], norm[pal + 1], norm[pal + 2]], tag = 4 + mat[id] + (emi[id] ? 4 : 0);
      for (const face of ACTOR_FACES) {
        const nx = x + face[0], ny = y + face[1], nz = z + face[2];
        if (nx >= 0 && nx < w && ny >= 0 && ny < l && nz >= 0 && nz < h && voxId[nz * strideZ + ny * w + nx]) continue;
        for (const index of ACTOR_ORDER) {
          const q = face[3][index];
          out.push(x + q[0], y + q[1], z + q[2], ...color, ...normal, tag);
        }
      }
    }
  }

  private buildTerrain() {
    const out = new Float32Array(GRID_W * GRID_H * FLOATS_PER_VERTEX), n = new Float32Array(3);
    for (let gy = 0; gy < GRID_H; gy++) for (let gx = 0; gx < GRID_W; gx++) this.writeTerrainVertex(out, gx, gy, n);
    return out;
  }

  private writeTerrainVertex(out: Float32Array, gx: number, gy: number, normal: Float32Array) {
    const x = gx * TERRAIN_STEP, y = gy * TERRAIN_STEP, z = this.world.visibleSurfaceElevation(x, y);
    this.minTerrainZ = Math.min(this.minTerrainZ, z);
    this.maxTerrainZ = Math.max(this.maxTerrainZ, z);
    const water = this.world.waterDepth(x, y) > 0, mat = water ? WATER : this.world.groundMaterial(x, y);
    const base = mat === GRASS_MATERIAL ? 0 : mat === DIRT ? 24 : mat === MUD ? 40 : mat === WATER ? 56 : mat === SOIL ? 112 : 144;
    const count = mat === GRASS_MATERIAL || mat === WATER ? 24 : 16;
    const colorIndex = mat === GRASS_MATERIAL || mat === DIRT || mat === MUD
      ? this.world.terrainColorIndex(x, y) : base + (hash(gx, gy, 47) * count | 0);
    const color = groundPalette[colorIndex];
    if (water) { normal[0] = 0; normal[1] = 0; normal[2] = 1; } else this.world.surfaceNormal(x, y, normal);
    const i = (gx + gy * GRID_W) * FLOATS_PER_VERTEX;
    out[i] = x; out[i + 1] = y; out[i + 2] = z;
    out[i + 3] = color[0] / 255; out[i + 4] = color[1] / 255; out[i + 5] = color[2] / 255;
    out[i + 6] = normal[0]; out[i + 7] = normal[1]; out[i + 8] = normal[2]; out[i + 9] = water ? 2 : 0;
  }

  private updateTerrain() {
    if (this.surfaceRevision === this.world.surfaceRevision) return;
    const edit = this.world.lastSurfaceEdit;
    const x0 = edit ? clamp(Math.floor(edit.x0 / TERRAIN_STEP), 0, GRID_W - 1) : 0;
    const x1 = edit ? clamp(Math.ceil(edit.x1 / TERRAIN_STEP), 0, GRID_W - 1) : GRID_W - 1;
    const y0 = edit ? clamp(Math.floor(edit.y0 / TERRAIN_STEP), 0, GRID_H - 1) : 0;
    const y1 = edit ? clamp(Math.ceil(edit.y1 / TERRAIN_STEP), 0, GRID_H - 1) : GRID_H - 1;
    const normal = new Float32Array(3);
    for (let y = y0; y <= y1; y++) {
      const start = (x0 + y * GRID_W) * FLOATS_PER_VERTEX;
      for (let x = x0; x <= x1; x++) this.writeTerrainVertex(this.terrainData, x, y, normal);
      const end = (x1 + y * GRID_W + 1) * FLOATS_PER_VERTEX;
      this.device.queue.writeBuffer(this.terrainBuffer, start * 4, this.terrainData.subarray(start, end));
    }
    this.surfaceRevision = this.world.surfaceRevision;
  }

  private updateView(camera: Camera, sim: Simulation, time: number) {
    this.scale = 1.11 * this.width / 640 * camera.zoom; this.ox = Math.round(this.width * .5 - camera.x * this.scale);
    this.oy = Math.round(this.height * .5 - camera.y * this.world.projection.squash * this.scale);
    this._viewL = camera.x - this.width / this.scale / 2; this._viewR = camera.x + this.width / this.scale / 2;
    this._viewT = camera.y - this.height / this.scale / this.world.projection.squash / 2;
    this._viewB = camera.y + this.height / this.scale / this.world.projection.squash / 2;
    this.lighting.update(sim.lighting); this.lighting.headlights = sim.headlights;
    const u = this.uniformData, projection = this.world.projection;
    u.set([camera.x, camera.y, this.scale, projection.squash, projection.lift, projection.depthY, projection.depthZ,
      this.width, this.height, this.lighting.red, this.lighting.green, this.lighting.blue,
      Math.cos(this.lighting.azimuth * TAU / 360) * Math.cos(this.lighting.elevation * TAU / 360),
      Math.sin(this.lighting.azimuth * TAU / 360) * Math.cos(this.lighting.elevation * TAU / 360),
      Math.sin(this.lighting.elevation * TAU / 360), time], 0);
    u.set([Number(sim.effects), this._viewL, this._viewT, this._viewR - this._viewL, this._viewB - this._viewT,
      VEGETATION_WIDTH, VEGETATION_HEIGHT, sim.tick, 1 - sim.destruction.cooldown / .64, sim.brake], 16);
    this.device.queue.writeBuffer(this.uniformBuffer, 0, u);
  }

  private updateGrassState(sim: Simulation) {
    const start = performance.now();
    sim.vegetation.writeMotion(this.vegetationData);
    this.device.queue.writeBuffer(this.vegetationBuffer, 0, this.vegetationData);
    for (let i = 0; i < this.world.chunks.length; i++) {
      const patch = this.world.chunks[i], chunk = this.grassChunks[i];
      if (chunk.revision === patch.revision) continue;
      this.writeGrassInstances(this.grassData, this.grassWords, chunk.start, patch.blades);
      const from = chunk.start * 8, to = from + chunk.count * 8;
      this.device.queue.writeBuffer(this.grassBuffer, from * 4, this.grassData.subarray(from, to));
      chunk.revision = patch.revision;
    }
    this.metrics.vegetation = performance.now() - start;
  }

  private updateTracks(sim: Simulation) {
    const data = this.trackData, times = sim.tracks.time, intensity = sim.tracks.intensity;
    data.fill(0);
    if (sim.effects && sim.tracks.active) {
      for (let y = 0; y < TRACK_H; y++) {
        const wy = clamp(Math.floor(this._viewT + (y + .5) / TRACK_H * (this._viewB - this._viewT)), 0, WORLD_H - 1);
        for (let x = 0; x < TRACK_W; x++) {
          const wx = clamp(Math.floor(this._viewL + (x + .5) / TRACK_W * (this._viewR - this._viewL)), 0, WORLD_W - 1);
          const i = wx + wy * WORLD_W, t = times[i];
          if (!t) continue;
          const age = sim.tick - t;
          if (age < 0 || age > 65535) continue;
          const p = (x + y * TRACK_W) * 4;
          data[p] = age & 255; data[p + 1] = age >>> 8; data[p + 2] = intensity[i]; data[p + 3] = 255;
        }
      }
    }
    this.device.queue.writeTexture({ texture: this.trackTexture }, data, { bytesPerRow: TRACK_W * 4 }, { width: TRACK_W, height: TRACK_H });
  }

  private updateWaves(sim: Simulation) {
    const data = this.waveData, source = sim.water.height, mask = this.world.waterMask;
    data.fill(0);
    for (let y = 0; y < WAVE_H; y++) {
      const src = y * WAVE_W, dst = y * WAVE_ROW;
      for (let x = 0; x < WAVE_W; x++) if (mask[src + x]) data[dst + x] = source[src + x];
    }
    this.device.queue.writeTexture({ texture: this.waveTexture }, data, { bytesPerRow: WAVE_ROW * 4 }, { width: WAVE_W, height: WAVE_H });
  }

  private drawGrass(pass: GpuPass) {
    const left = clamp(((this._viewL - 22) / 32) | 0, 0, WORLD_W / 32 - 1);
    const right = clamp(((this._viewR + 22) / 32) | 0, 0, WORLD_W / 32 - 1);
    const top = clamp(((this._viewT - 72) / 32) | 0, 0, WORLD_H / 32 - 1);
    const bottom = clamp(((this._viewB + 173) / 32) | 0, 0, WORLD_H / 32 - 1);
    this.metrics.grass = 0;
    pass.setPipeline(this.grassPipeline); pass.setBindGroup(0, this.grassGroup); pass.setVertexBuffer(0, this.grassBuffer);
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
      const chunk = this.grassChunks[x + y * (WORLD_W / 32)];
      if (!chunk.count) continue;
      pass.draw(12, chunk.count, 0, chunk.start);
      this.metrics.grass += chunk.count;
    }
  }

  render(sim: Simulation, pose: Pose, camera: Camera, time: number, _alpha = 1) {
    const total = performance.now();
    this.updateView(camera, sim, time);
    let mark = performance.now();
    this.updateTerrain();
    this.metrics.terrain = performance.now() - mark;
    this.updateGrassState(sim); this.updateTracks(sim);
    mark = performance.now();
    this.updateWaves(sim);
    this.metrics.water = performance.now() - mark;
    const texture = this.context.getCurrentTexture();
    this.currentTexture = texture;
    const depth = this.terrainDepth;
    const encoder = this.device.createCommandEncoder();
    const timestamp = this.nextTimestampReadback();
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: texture.createView(), clearValue: { r: .045, g: .095, b: .077, a: 1 }, loadOp: 'clear', storeOp: 'store' }],
      depthStencilAttachment: { view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
      timestampWrites: timestamp ? { querySet: this.timestampQuery, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } : undefined });
    pass.setPipeline(this.meshPipeline); pass.setBindGroup(0, this.meshGroup);
    pass.setVertexBuffer(0, this.terrainBuffer); pass.setIndexBuffer(this.terrainIndex, 'uint32');
    const x0 = clamp((this._viewL / TERRAIN_STEP) | 0, 0, GRID_W - 2), x1 = clamp((this._viewR / TERRAIN_STEP + 1) | 0, 1, GRID_W - 1);
    const elevationScale = this.world.projection.lift / this.world.projection.squash;
    const y0 = clamp(((this._viewT + this.minTerrainZ * elevationScale) / TERRAIN_STEP) | 0, 0, GRID_H - 2);
    const y1 = clamp(((this._viewB + this.maxTerrainZ * elevationScale) / TERRAIN_STEP + 1) | 0, 1, GRID_H - 1);
    for (let y = y0; y < y1; y++) pass.drawIndexed((x1 - x0) * 6, 1, (y * (GRID_W - 1) + x0) * 6);
    this.drawActors(pass, sim, pose, time);
    this.drawSprites(pass, sim, time);
    this.drawGrass(pass);
    pass.end();
    if (timestamp && this.timestampResolve) {
      encoder.resolveQuerySet(this.timestampQuery!, 0, 2, this.timestampResolve, 0);
      encoder.copyBufferToBuffer(this.timestampResolve, 0, timestamp.buffer, 0, 16);
    }
    if (this.captureBuffer) encoder.copyTextureToBuffer({ texture },
      { buffer: this.captureBuffer, bytesPerRow: this.captureBytesPerRow, rowsPerImage: this.height },
      { width: this.width, height: this.height, depthOrArrayLayers: 1 });
    this.device.queue.submit([encoder.finish()]);
    if (timestamp) this.readTimestamp(timestamp);
    this.metrics.render = performance.now() - total;
  }

  async captureTo(target: HTMLCanvasElement, sim: Simulation, pose: Pose, camera: Camera, time: number) {
    const bytesPerRow = Math.ceil(this.width * 4 / 256) * 256;
    const buffer = this.device.createBuffer({ size: bytesPerRow * this.height, usage: BUFFER.mapRead | BUFFER.copyDst });
    this.captureBuffer = buffer; this.captureBytesPerRow = bytesPerRow;
    this.render(sim, pose, camera, time, 1);
    this.captureBuffer = null;
    await this.copyToTarget(target, buffer, bytesPerRow);
  }

  async captureCurrentTo(target: HTMLCanvasElement) {
    if (!this.currentTexture) throw new Error('No WebGPU frame has been rendered');
    const bytesPerRow = Math.ceil(this.width * 4 / 256) * 256;
    const buffer = this.device.createBuffer({ size: bytesPerRow * this.height, usage: BUFFER.mapRead | BUFFER.copyDst });
    const encoder = this.device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture: this.currentTexture },
      { buffer, bytesPerRow, rowsPerImage: this.height }, { width: this.width, height: this.height, depthOrArrayLayers: 1 });
    this.device.queue.submit([encoder.finish()]);
    await this.copyToTarget(target, buffer, bytesPerRow);
  }

  private async copyToTarget(target: HTMLCanvasElement, buffer: GpuBuffer, bytesPerRow: number) {
    await buffer.mapAsync(1);
    const source = new Uint8Array(buffer.getMappedRange());
    const pixels = new Uint8ClampedArray(this.width * this.height * 4);
    for (let y = 0; y < this.height; y++) pixels.set(source.subarray(y * bytesPerRow, y * bytesPerRow + this.width * 4), y * this.width * 4);
    buffer.unmap(); buffer.destroy();
    target.width = this.width; target.height = this.height;
    target.getContext('2d')!.putImageData(new ImageData(pixels, this.width, this.height), 0, 0);
  }

  private nextTimestampReadback() {
    if (!this.timestampQuery) return null;
    for (let i = 0; i < this.timestampReadbacks.length; i++) {
      const index = (this.timestampCursor + i) % this.timestampReadbacks.length;
      const slot = this.timestampReadbacks[index];
      if (slot.busy) continue;
      slot.busy = true; this.timestampCursor = (index + 1) % this.timestampReadbacks.length;
      return slot;
    }
    return null;
  }

  private readTimestamp(slot: { buffer: GpuBuffer; busy: boolean }) {
    slot.buffer.mapAsync(1).then(() => {
      const values = new BigUint64Array(slot.buffer.getMappedRange());
      this.gpuTime = Number(values[1] - values[0]) / 1_000_000;
      slot.buffer.unmap(); slot.busy = false;
    }).catch(() => { slot.busy = false; });
  }

  private drawActors(pass: GpuPass, sim: Simulation, p: Pose, time: number) {
    const vehicleStart = performance.now(), values: number[] = [];
    const motion = vehicleAnimation(time, sim.velocity, sim.destruction.cooldown);
    let slot = 0;
    pass.setPipeline(this.meshPipeline); pass.setBindGroup(0, this.meshGroup); pass.setVertexBuffer(0, this.actorMeshBuffer);
    const frameL = ((Math.floor(p.left / .3) % 12) + 12) % 12, frameR = ((Math.floor(p.right / .3) % 12) + 12) % 12;
    const bodyYaw = p.heading - TAU / 4, turretYaw = p.turret - TAU / 4;
    slot = this.drawPart(pass, slot, this.models.hull, p, 0, 0, 0, -21, -27, 0, bodyYaw, p.pitch, p.roll);
    slot = this.drawPart(pass, slot, this.models.tracks[frameL], p, 17, 0, .15, -5, -27, 0, bodyYaw, p.pitch, p.roll, -1);
    slot = this.drawPart(pass, slot, this.models.tracks[frameR], p, -17, 0, .15, -5, -27, 0, bodyYaw, p.pitch, p.roll);
    slot = this.drawPart(pass, slot, this.models.lamps, p, 0, .55, .28, -21, -27, 0, bodyYaw, p.pitch, p.roll);
    slot = this.drawPart(pass, slot, this.models.fan, p, -11, -11, 14, -6, -6, 0, bodyYaw + motion.fanAngle, p.pitch, p.roll);
    slot = this.drawPart(pass, slot, this.models.fan, p, 11, -11, 14, -6, -6, 0, bodyYaw + motion.fanAngle, p.pitch, p.roll);
    if (sim.brake > .13) slot = this.drawPart(pass, slot, this.models.brakeLights, p, 0, 0, 10, -15, -2, 0, bodyYaw, p.pitch, p.roll);
    slot = this.drawPart(pass, slot, this.models.turret, p, 0, -3, 12.1, -15, -15, 0, turretYaw, p.pitch * .72, p.roll * .65);
    slot = this.drawPart(pass, slot, this.models.gun, p, 0, 4 - sim.destruction.recoil, 20, -4, -4, -4, turretYaw, p.pitch * .72, p.roll * .65);
    slot = this.drawPart(pass, slot, this.models.radar, p, 0, -9, 36, -7, -7, 0, turretYaw + motion.radarAngle, p.pitch * .72, p.roll * .65);
    slot = this.drawPart(pass, slot, this.models.antenna, p, -10, -8, 34, -3, -3, 0, turretYaw,
      p.pitch * .72 + motion.antennaPitch, p.roll * .65 + motion.antennaRoll);
    for (let i = 0; i < this.models.statusLights.length; i++) if (motion.status[i]) {
      slot = this.drawPart(pass, slot, this.models.statusLights[i], p, (i - 1) * 9, -15 + i * 4, 17,
        -2, -2, 0, bodyYaw, p.pitch, p.roll);
    }
    this.device.queue.writeBuffer(this.actorTransformBuffer, 0, this.actorTransformData.subarray(0, slot * 12));
    const effectsStart = performance.now(); this.shadow(values, p); this.effects(values, sim);
    this.metrics.effects = performance.now() - effectsStart;
    const data = Float32Array.from(values);
    this.ensureActorCapacity(data.byteLength);
    if (data.length) this.device.queue.writeBuffer(this.actorBuffer, 0, data);
    if (data.length) { pass.setVertexBuffer(0, this.actorBuffer); pass.draw(data.length / FLOATS_PER_VERTEX); }
    this.metrics.vehicle = performance.now() - vehicleStart;
  }

  private ensureActorCapacity(bytes: number) {
    if (bytes <= this.actorCapacity) return;
    this.actorBuffer.destroy(); this.actorCapacity = 2 ** Math.ceil(Math.log2(bytes));
    this.actorBuffer = this.device.createBuffer({ size: this.actorCapacity, usage: BUFFER.vertex | BUFFER.copyDst });
  }

  private drawPart(pass: GpuPass, slot: number, v: Volume, p: Pose, px: number, py: number, pz: number,
    ox: number, oy: number, oz: number, yaw: number, pitch: number, roll: number, mirror = 1) {
    const range = this.actorMeshes.get(v);
    if (!range?.count) return slot;
    const a = Math.cos(yaw), b = Math.sin(yaw), u = Math.cos(pitch), w = Math.sin(pitch), c = Math.cos(roll), d = Math.sin(roll);
    const m = [(a * c + b * w * d), -b * u, (a * d - b * w * c), (b * c - a * w * d), a * u,
      (b * d + a * w * c), -u * d, w, c * u];
    const index = slot * 12, transforms = this.actorTransformData;
    const tx = p.x + m[0] * (px + ox) + m[1] * (py + oy) + m[2] * (pz + oz);
    const ty = p.y + m[3] * (px + ox) + m[4] * (py + oy) + m[5] * (pz + oz);
    const tz = p.z + m[6] * (px + ox) + m[7] * (py + oy) + m[8] * (pz + oz);
    transforms[index] = m[0] * mirror; transforms[index + 1] = m[1]; transforms[index + 2] = m[2]; transforms[index + 3] = tx;
    transforms[index + 4] = m[3] * mirror; transforms[index + 5] = m[4]; transforms[index + 6] = m[5]; transforms[index + 7] = ty;
    transforms[index + 8] = m[6] * mirror; transforms[index + 9] = m[7]; transforms[index + 10] = m[8]; transforms[index + 11] = tz;
    pass.draw(range.count, 1, range.first, slot);
    return slot + 1;
  }

  private shadow(out: number[], p: Pose) {
    const c = Math.cos(p.heading), s = Math.sin(p.heading), dark = [.035,.045,.055], normal = [0,0,1];
    for (const side of [-1,1]) for (let n = 0; n < 28; n++) {
      const a = n * TAU / 28, b = (n + 1) * TAU / 28;
      const point = (angle: number) => {
        const lx = Math.cos(angle) * 15 + side * 16, ly = Math.sin(angle) * 29;
        const x = p.x + c * ly - s * lx, y = p.y + s * ly + c * lx;
        return [x,y,this.world.groundElevation(x,y)+.13];
      };
      const center = [p.x + side * -s * 16, p.y + side * c * 16, p.z + .2], q = point(a), r = point(b);
      for (const xyz of [center,q,r]) out.push(...xyz,...dark,...normal,0);
    }
  }

  private effects(out: number[], sim: Simulation) {
    const p = sim.particles.data;
    for (let i = 0; i < p.length; i += PARTICLE_STRIDE) {
      const life = p[i + 6]; if (life <= 0) continue;
      const type = p[i + 8], color = type === SPRAY ? [.55,.85,.85] : type === EXHAUST ? [.25,.30,.32] : [.55,.36,.25];
      const r = type === SPRAY ? .85 : .55, x=p[i],y=p[i+1],z=p[i+2];
      this.quad(out,x-r,y,z-r,x+r,y,z+r,color,1);
    }
    const shots = sim.destruction.shots;
    for (let i=0;i<shots.length;i+=14) if (shots[i]) {
      const x=shots[i+8],y=shots[i+9],z=shots[i+10]; this.quad(out,x-1,y,z-1,x+1,y,z+1,[1,.72,.28],3);
    }
    const fragments=sim.destruction.fragments;
    for (let i=0;i<fragments.length;i+=12) if (fragments[i+7]>0) {
      const kind=fragments[i+8], color=kind===2?[1,.34,.12]:kind===3?[.54,.79,.87]:kind===4?[.11,.12,.13]:[.42,.34,.28];
      this.quad(out,fragments[i]-.7,fragments[i+1],fragments[i+2]-.7,fragments[i]+.7,fragments[i+1],fragments[i+2]+.7,color,kind===2?3:0);
    }
  }

  private quad(out:number[],x0:number,y:number,z0:number,x1:number,y2:number,z1:number,color:number[],tag:number) {
    const vertices=[[x0,y,z0],[x1,y,z0],[x1,y2,z1],[x0,y,z0],[x1,y2,z1],[x0,y2,z1]];
    for(const p of vertices) out.push(...p,...color,0,0,1,tag);
  }

  private drawSprites(pass: GpuPass, sim: Simulation, time: number) {
    const data:number[]=[];
    for(let i=0;i<this.world.props.length;i++){
      const prop=this.world.props[i],broken=prop.crushed>0||prop.damage>=.88;
      if(broken&&prop.kind===2) continue;
      if(prop.x<this._viewL-59||prop.x>this._viewR+59||prop.y<this._viewT-125||prop.y>this._viewB+269) continue;
      const variant=broken&&prop.kind===0?6:prop.kind, spriteIndex=variant*3+prop.variant, sprite=this.sprites[spriteIndex];
      const s=Math.max(.39,this.scale*prop.size*(broken&&prop.kind!==0?.43:1));
      const left=Math.round(this.projectX(prop.x)-sprite.ox*s), top=Math.round(this.projectY(prop.y,prop.z)-sprite.oy*s);
      const atlasX=(spriteIndex%3)*84, atlasY=this.spriteRowOffset(spriteIndex);
      const x0=left,x1=left+sprite.width*s,y0=top,y1=top+sprite.height*s,rootY=this.projectY(prop.y,prop.z);
      const sway=sim.effects&&prop.kind<2&&!broken?windX(prop.x,prop.y,time)*this.scale*4.2:0;
      const uv=[[atlasX,atlasY],[atlasX+sprite.width,atlasY],[atlasX+sprite.width,atlasY+sprite.height],[atlasX,atlasY],[atlasX+sprite.width,atlasY+sprite.height],[atlasX,atlasY+sprite.height]];
      const xy=[[x0,y0],[x1,y0],[x1,y1],[x0,y0],[x1,y1],[x0,y1]], base=prop.y*this.world.projection.depthY+prop.z*this.world.projection.depthZ;
      for(let j=0;j<6;j++) data.push(xy[j][0],xy[j][1],uv[j][0],uv[j][1],base,s,sway,rootY,sprite.height*s);
    }
    if(!data.length) return;
    const vertices=Float32Array.from(data);
    this.device.queue.writeBuffer(this.spriteBuffer,0,vertices);
    pass.setPipeline(this.spritePipeline); pass.setBindGroup(0,this.spriteCameraGroup); pass.setBindGroup(1,this.spriteGroup);
    pass.setVertexBuffer(0,this.spriteBuffer); pass.draw(vertices.length/9);
  }

  private spriteRowOffset(index:number){
    let y=0;
    for(let row=0;row<(index/3|0);row++) y+=Math.max(...this.sprites.slice(row*3,row*3+3).map(s=>s.height));
    return y;
  }

  projectX(x:number){return x*this.scale+this.ox;}
  projectY(y:number,z:number){return this.world.projection.plane(y,z)*this.scale+this.oy;}
  depth(y:number,z:number){return this.world.projection.depth(y,z)*this.scale;}
  get invScale(){return 1/this.scale;}
  get viewL(){return this._viewL;} get viewR(){return this._viewR;} get viewT(){return this._viewT;} get viewB(){return this._viewB;}
  setCameraElevation(degrees:number){this.world.setCameraElevation(degrees);this.sprites=sceneryModels(this.world.projection);this.uploadSpriteAtlas();}
  cycleResolution(){this.resolution=(this.resolution+1)%3; const size=[[384,216],[640,360],[960,540]][this.resolution];
    this.width=size[0];this.height=size[1];this.canvas.width=this.width;this.canvas.height=this.height;
    this.terrainDepth.destroy();this.terrainDepth=this.texture(this.width,this.height,'depth24plus',TEXTURE.render);
    this.context.configure({device:this.device,format:this.format,alphaMode:'opaque',usage:TEXTURE.render|TEXTURE.copySrc});}
  get memoryEstimateBytes(){return this.uniformData.byteLength+this.terrainData.byteLength+
    this.uniformData.byteLength+this.terrainData.byteLength+(GRID_W-1)*(GRID_H-1)*6*4+
    this.grassData.byteLength*2+this.vegetationData.byteLength*2+TRACK_W*TRACK_H*8+
    this.waveData.byteLength+WAVE_W*WAVE_H*4+1024*1024+this.actorCapacity+this.actorMeshBytes+
    this.actorTransformData.byteLength*2+this.spriteAtlasBytes+
    this.width*this.height*8+16*(this.timestampReadbacks.length+1);}
  destroy(){
    this.uniformBuffer.destroy();this.actorMeshBuffer.destroy();this.actorTransformBuffer.destroy();this.terrainBuffer.destroy();this.terrainIndex.destroy();this.grassBuffer.destroy();
    this.vegetationBuffer.destroy();this.spriteBuffer.destroy();this.actorBuffer.destroy();
    this.paletteAtlas.destroy();this.normalAtlas.destroy();this.depthAtlas.destroy();this.trackTexture.destroy();
    this.waveTexture.destroy();this.terrainDepth.destroy();this.timestampQuery?.destroy();this.timestampResolve?.destroy();
    for (const slot of this.timestampReadbacks) slot.buffer.destroy();
    this.device.destroy();
  }
  preferCannonPlane(_enabled:boolean){}
  vehiclePixels():number|null{return null;}
  terrainDepthAt(sx:number,sy:number){
    const x=clamp(Math.floor((sx-this.ox)*this.invScale),0,WORLD_W-1),plane=(sy-this.oy)*this.invScale;
    const y=clamp(Math.floor(plane)-ATLAS_TOP,0,ATLAS_H-1);return this.world.atlasDepth[y*WORLD_W+x]*this.scale;
  }
  surfaceSample(sx:number,sy:number):SurfaceSample|null{
    if(sx<0||sy<0||sx>=this.width||sy>=this.height)return null;
    const x=clamp((sx-this.ox)*this.invScale,0,WORLD_W-1),plane=(sy-this.oy)*this.invScale;
    const row=clamp(Math.floor(plane)-ATLAS_TOP,0,ATLAS_H-1),i=row*WORLD_W+(x|0),wx=x|0,wy=this.world.atlasY[i];
    const normal=new Float32Array(3);if(this.world.waterDepth(wx,wy)>0)normal[2]=1;else this.world.surfaceNormal(wx,wy,normal);
    return {objectId:0,depth:this.world.atlasDepth[i],emission:false,albedo:groundPalette[this.world.atlasColor[i]],
      material:this.world.surface(wx,wy),normal:[normal[0],normal[1],normal[2]]};
  }
  unproject(sx:number,sy:number,out:Float64Array){
    const x=(sx-this.ox)*this.invScale,plane=(sy-this.oy)*this.invScale,row=clamp(Math.floor(plane)-ATLAS_TOP,0,ATLAS_H-1),i=row*WORLD_W+clamp(Math.floor(x),0,WORLD_W-1);
    out[0]=clamp(x,0,WORLD_W);out[1]=clamp(this.world.atlasY[i],0,WORLD_H);if(out.length>2)out[2]=this.world.atlasHeight[i]/256;
  }
}
