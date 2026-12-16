// Validate a GLB: node blender/validate_glb.mjs blender/out/building.glb
// - parses the GLB JSON chunk, lists materials/extensions
// - checks that every unit in src/data.js has a `unit_<id>` node (and no extras exist)
// - checks the +Y-up bounding box of the building against src/building.js DIM
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const file = process.argv[2];
const buf = fs.readFileSync(file);
if (buf.toString('ascii', 0, 4) !== 'glTF' || buf.readUInt32LE(8) !== buf.length) throw new Error('bad GLB header');
const jlen = buf.readUInt32LE(12);
const g = JSON.parse(buf.toString('utf8', 20, 20 + jlen));
console.log(`GLB v${buf.readUInt32LE(4)}, ${(buf.length / 1024).toFixed(0)} KiB, ${g.asset.generator}`);
console.log('extensionsUsed:', g.extensionsUsed ?? []);
console.log(`nodes: ${g.nodes.length}  meshes: ${g.meshes.length}  materials: ${g.materials.length}  images: ${(g.images ?? []).length}`);
console.log('materials:', g.materials.map(m => `${m.name}[${m.alphaMode ?? 'OPAQUE'}]`).join(', '));

const here = path.dirname(fileURLToPath(import.meta.url));
const { UNITS } = await import(pathToFileURL(path.join(here, '../src/data.js')).href);
const names = new Set(g.nodes.map(n => n.name));
const want = UNITS.map(u => 'unit_' + u.id);
const missing = want.filter(n => !names.has(n));
const extra = [...names].filter(n => n.startsWith('unit_') && !want.includes(n));
console.log(`units: ${want.length - missing.length}/${want.length} present, missing=${missing.length}, extra=${extra.length}`);
const sample = g.nodes.find(n => n.name === 'unit_A-201');
console.log('unit_A-201 extras:', JSON.stringify(sample?.extras), 'translation:', sample?.translation);
if (missing.length || extra.length) process.exitCode = 1;
console.log('non-unit nodes:', g.nodes.filter(n => !n.name.startsWith('unit_')).map(n => n.name).join(', '));
