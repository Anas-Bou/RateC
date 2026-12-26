import * as icons from 'lucide';
import { countries } from './countries.js';

export const assets = new Map([
  ['/', 'public/index.html'],
  ['/privacy', 'public/privacy.html'],
  ['/app.js', 'public/app.js'],
  ['/gps.js', 'node_modules/exifr/dist/lite.esm.js'],
  ['/style.css', 'public/style.css'],
  ['/logo.svg', 'public/logo.svg'],
  ['/landmarks.png', 'public/landmarks.png'],
  ['/sans.woff2', 'node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2'],
  ['/serif.woff2', 'node_modules/@fontsource-variable/lora/files/lora-latin-wght-italic.woff2'],
]);
for (const { code } of countries) {
  assets.set('/photos/' + code + '.webp', 'public/photos/' + code + '.webp');
  assets.set('/flags/' + code + '.svg', 'node_modules/country-flag-icons/3x2/' + code + '.svg');
}

// Ship only the icons used in the interface.
const iconNames =
  'Plus Search Bookmark ArrowUpDown ChevronDown ChevronRight Globe Grid2X2 List Star X Check ArrowLeft MapPin Camera ShieldCheck ArrowRight Navigation Compass CircleHelp Trash2 CircleCheck LoaderCircle'.split(
    ' ',
  );
export const sprite =
  '<svg xmlns="http://www.w3.org/2000/svg">' +
  iconNames
    .map((name) => {
      const nodes = icons[name][2]
        .map(
          ([tag, props]) =>
            '<' +
            tag +
            ' ' +
            Object.entries(props)
              .map(([k, v]) => k + '="' + v + '"')
              .join(' ') +
            '/>',
        )
        .join('');
      return '<symbol viewBox="0 0 24 24" id="' + name + '">' + nodes + '</symbol>';
    })
    .join('') +
  '</svg>';
