export const POLISH_DURATION = 53;
export const POLISH_SCENES = [
  { start: 0, name: 'Wind through the meadow', x: 837, y: 874, heading: -.13, cx: 868, cy: 859, zoom: 1 },
  { start: 2, name: 'Grass in motion', x: 835, y: 860, heading: -.20, cx: 875, cy: 830, zoom: 1.31 },
  { start: 14, name: 'Reverse and pivot in mud', x: 0, y: 911, heading: 1.57, cx: 1041, cy: 886, zoom: 1.38 },
  { start: 20, name: 'Contact with boulders', x: 599, y: 902, heading: -.045, cx: 642, cy: 885, zoom: 1.32 },
  { start: 23.5, name: 'Contact with a tree', x: 715, y: 1083, heading: Math.PI, cx: 678, cy: 1062, zoom: 1.34 },
  { start: 27, name: 'Along the escarpment', x: 730, y: 913, heading: -1.27, cx: 770, cy: 833, zoom: 1.1 },
  { start: 32, name: 'Cannon traverse', x: 837, y: 874, heading: -.13, cx: 868, cy: 859, zoom: 1 },
  { start: 40, name: 'Ignition to dissipation', x: 874.7, y: 829.6, heading: -.88, cx: 945, cy: 824, zoom: 1 },
  { start: 47, name: 'Firelight at the ford', x: 885, y: 841, heading: -.36, cx: 945, cy: 824, zoom: 1 },
] as const;

export function polishScene(time: number) {
  let index = POLISH_SCENES.length - 1;
  while (POLISH_SCENES[index].start > time && index > 0) index--;
  return index;
}
