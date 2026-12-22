import { readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { crc32, deflateSync, inflateSync } from 'node:zlib';

// The verified splash stores raw deflate blocks. Repack its contiguous IDAT stream
// without changing the filtered scanlines or any other PNG chunks.
function compressSplash(png) {
  const blocks = [];
  let start, end;
  for (let pos = 8; pos < png.length; pos += png.readUInt32BE(pos) + 12) {
    if (png.toString('ascii', pos + 4, pos + 8) !== 'IDAT') continue;
    start ??= pos;
    end = pos + png.readUInt32BE(pos) + 12;
    blocks.push(png.subarray(pos + 8, end - 4));
  }
  const data = deflateSync(inflateSync(Buffer.concat(blocks)), { level: 9 });
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length);
  chunk.write('IDAT', 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4);
  return Buffer.concat([png.subarray(0, start), chunk, png.subarray(end)]);
}

const root = fileURLToPath(new URL('../', import.meta.url));
const scene = JSON.parse(await readFile(path.join(root, 'docs/baseline/scene.json'), 'utf8'));
const inventory = JSON.parse(await readFile(path.join(root, 'docs/baseline/assets.json'), 'utf8'));
const level = scene.serialized_files.find(d => d.source === 'baseline/Assets/1level.unity');
const objects = new Map(level.objects.map(o => [o.id, o]));
const generatedAssets = path.join(root, 'web/public/assets');
await rm(generatedAssets, { recursive: true, force: true });
const referenceFiles = new Map(scene.serialized_files.map(file => [file.source, file]));
const classicSplash = 'baseline/Assets/Visual/splash.png';
const gameplayReferences = new Set(['baseline/Assets/Visual/ICON.png', classicSplash]);
const queue = ['baseline/Assets/1level.unity'];
while (queue.length) {
  const source = queue.pop();
  if (gameplayReferences.has(source)) continue;
  gameplayReferences.add(source);
  for (const object of referenceFiles.get(source)?.objects ?? []) {
    for (const ref of object.references) if (ref.source.startsWith('baseline/Assets/')) queue.push(ref.source);
  }
}
const destinations = new Set();
const textures = {};
const media = {};
for (const asset of inventory.assets) {
  if (asset.standard_mobile_asset || !['png', 'mp3', 'wav', 'ttf'].includes(asset.category)) continue;
  if (asset.category === 'png' && !gameplayReferences.has(asset.path)) continue;
  const key = asset.path.slice('baseline/Assets/'.length);
  const webPath = key.split('/').map(part => part.replace(/[^a-zA-Z0-9._-]/g, '-')).join('/');
  const dest = path.join(generatedAssets, webPath);
  await mkdir(path.dirname(dest), { recursive: true });
  if (destinations.has(dest)) throw new Error('Colliding browser asset paths: ' + key);
  destinations.add(dest);
  const bytes = await readFile(path.join(root, asset.path));
  if (createHash('sha256').update(bytes).digest('hex') !== asset.sha256) throw new Error('Baseline media changed: ' + asset.path);
  await writeFile(dest, asset.path === classicSplash ? compressSplash(bytes) : bytes);
  // Phaser and the art review load these URLs directly, outside Vite's URL rewriting.
  media[key] = './assets/' + webPath;
  // Only the ?classic page background needs the splash. Phaser preloads every texture.
  if (asset.category !== 'png' || asset.path === classicSplash) continue;
  const sprites = {};
  for (const frame of asset.sprites ?? []) {
    const cached = asset.import_cache.objects.find(o => o.id === frame.id).data;
    const vertices = cached.m_RD.vertices.Array.map(v => v.pos);
    const minX = Math.min(...vertices.map(v => v.x));
    const maxX = Math.max(...vertices.map(v => v.x));
    const minY = Math.min(...vertices.map(v => v.y));
    const maxY = Math.max(...vertices.map(v => v.y));
    sprites[frame.id] = {
      name: frame.name, rect: frame.source_rect_top_left,
      width: maxX - minX, height: maxY - minY,
      centerX: (minX + maxX) / 2, centerY: (minY + maxY) / 2,
    };
  }
  textures[key] = { url: media[key], width: asset.image.width, height: asset.image.height, sprites };
}
const clips = {};
for (const file of inventory.animation_files) {
  if (!file.source.endsWith('.anim')) continue;
  const clip = file.objects[0];
  const externals = new Map(file.externals.map(e => [e.file_id, e.source_path]));
  clips[clip.data.m_Name] = {
    duration: clip.data.m_AnimationClipSettings.m_StopTime,
    keys: clip.data.m_PPtrCurves.Array.flatMap(curve => curve.curve.Array.map(key => ({
      time: key.time,
      texture: externals.get(key.value.m_FileID)?.slice('baseline/Assets/'.length),
      frame: key.value.m_PathID,
    }))),
  };
}
const terrain = [];
const staticSprites = [];
for (const entity of level.entities) {
  if (!entity.active_in_hierarchy) continue;
  for (const component of entity.components) {
    if (!component.enabled) continue;
    const record = objects.get(component.id);
    if (['ground', 'Shore', 'leftWall', 'rightWall', 'wall', 'boxTop'].includes(entity.name)) {
      const paths = component.world_paths ?? (component.world_polygon ? [component.world_polygon] : []);
      for (const polygon of paths) terrain.push({
        id: component.id, name: entity.name,
        kind: ['wall', 'boxTop'].includes(entity.name) ? 'turret' : 'ground',
        points: polygon.map(([x, y]) => ({ x, y })),
      });
    }
    if (component.type === 'SpriteRenderer' && !['Character', 'enemy'].includes(entity.name)) {
      const ref = record.references.find(r => r.field === 'm_Sprite');
      if (!ref) continue;
      const m = entity.world_matrix;
      const c = record.data.m_Color;
      staticSprites.push({
        name: entity.name, texture: ref.source.slice('baseline/Assets/'.length), frame: ref.object_id,
        x: entity.world_position[0], y: entity.world_position[1],
        scaleX: m[0][0], scaleY: m[1][1],
        depth: (record.data.m_SortingLayerID ? -100 : 0) + record.data.m_SortingOrder,
        tint: (Math.round(c.r * 255) << 16) | (Math.round(c.g * 255) << 8) | Math.round(c.b * 255),
      });
    }
  }
}
const entity = name => level.entities.find(e => e.name === name);
const planeFile = scene.serialized_files.find(d => d.source.endsWith('/plein.prefab'));
const planeBox = planeFile.objects.find(o => o.type === 'BoxCollider2D').data;
const planeScale = planeFile.entities.find(e => e.name === 'plein').world_matrix[0][0];
const config = {
  terrain, playerStart: { x: entity('Character').world_position[0], y: entity('Character').world_position[1] },
  enemyStart: { x: entity('enemy').world_position[0], y: entity('enemy').world_position[1] },
  leftSpawn: { x: entity('spawnPointLeft').world_position[0], y: entity('spawnPointLeft').world_position[1] },
  rightSpawn: { x: entity('spawnPointRight').world_position[0], y: entity('spawnPointRight').world_position[1] },
  turrets: level.entities.filter(e => e.name === 'shuter').map((e, id) => ({ id, x: e.world_position[0], y: e.world_position[1] })),
  planeBody: { halfX: planeBox.m_Size.x * planeScale / 2, halfY: planeBox.m_Size.y * planeScale / 2,
    offsetX: planeBox.m_Center.x * planeScale, offsetY: planeBox.m_Center.y * planeScale },
};
const camera = entity('Main Camera').world_position;
const output = { textures, media, clips, staticSprites, config, camera: { x: camera[0], y: camera[1], halfHeight: 14 } };
await mkdir(path.join(root, 'web/src/generated'), { recursive: true });
await writeFile(path.join(root, 'web/src/generated/baseline.json'), JSON.stringify(output));
console.log(`Prepared ${Object.keys(textures).length} original textures and ${terrain.length} collision polygons; baseline unchanged.`);
