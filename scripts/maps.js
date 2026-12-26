import { readFileSync, existsSync } from 'node:fs';
import { geoCentroid, geoGraticule10, geoOrthographic, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import { iso1N3Code } from '@rapideditor/country-coder';
import sharp from 'sharp';
import { countries } from '../countries.js';

const load = (resolution) => {
  const atlas = JSON.parse(readFileSync('node_modules/world-atlas/countries-' + resolution + 'm.json'));
  return feature(atlas, atlas.objects.countries).features;
};
const base = load(110),
  detailed = load(50);
const palette = [
  ['#e7f2ff', '#bbd5f3', '#5387e2'],
  ['#e3f6f7', '#b8e3e1', '#389f9f'],
  ['#f2edfc', '#dacef6', '#9472ce'],
  ['#f9eee6', '#f3d9c6', '#d68750'],
];
for (const [i, country] of countries.entries()) {
  const target = 'public/photos/' + country.code + '.webp';
  if (existsSync(target)) continue;
  const shape = detailed.find((f) => f.id === iso1N3Code(country.code));
  const [lon, lat] = shape ? geoCentroid(shape) : [179.2, -8.5];
  const project = geoOrthographic().rotate([-lon, -lat]).translate([165, 90]).scale(217);
  const path = geoPath(project);
  const [water, land, fill] = palette[i % 4];
  const svg =
    '<svg width="990" height="540" viewBox="0 0 330 180" xmlns="http://www.w3.org/2000/svg">' +
    '<rect width="330" height="180" fill="' +
    water +
    '"/>' +
    '<path d="' +
    path({ type: 'FeatureCollection', features: base }) +
    '" stroke="' +
    water +
    '" stroke-width=".6" fill="' +
    land +
    '"/>' +
    '<path d="' +
    path(geoGraticule10()) +
    '" stroke="#fff" stroke-opacity=".6" stroke-width=".6" fill="none"/>' +
    (shape
      ? '<path d="' + path(shape) + '" fill="' + fill + '" stroke="white" stroke-width=".6"/>'
      : '') +
    '<circle cx="165" cy="90" r="6" fill="#2045be" stroke="white" stroke-width="2.5"/></svg>';
  await sharp(Buffer.from(svg)).webp({ quality: 85 }).toFile(target);
}
