// Mantém com o build os textos das dependências distribuídas com o jogo.
import { readFile, writeFile } from 'node:fs/promises';
const packages = [
  'react',
  'react-dom',
  'scheduler',
  'three',
  'three-bvh-csg',
  'three-mesh-bvh',
  'lucide-react',
  '@fontsource/barlow',
  '@fontsource/barlow-condensed',
  '@recast-navigation/core',
  '@recast-navigation/generators',
  '@recast-navigation/wasm',
  'recast-navigation',
];
const sections = ['ExploraStruct · créditos de componentes de terceiros\n'];
for (const name of packages) {
  try {
    sections.push(
      name +
        '\n' +
        (await readFile(new URL('../node_modules/' + name + '/LICENSE', import.meta.url), 'utf8')),
    );
  } catch {
    const p = JSON.parse(
      await readFile(new URL('../node_modules/' + name + '/package.json', import.meta.url), 'utf8'),
    );
    sections.push(name + ' · ' + p.license);
  }
}
sections.push(
  'Rapier 3D (Dimforge) e Draco (Google) · Apache License 2.0\n' +
    (await readFile(
      new URL('../node_modules/@tauri-apps/cli/LICENSE-APACHE-2.0', import.meta.url),
      'utf8',
    )),
);
sections.push(
  'meshoptimizer / MeshoptDecoder\n' +
    (await readFile(new URL('../node_modules/meshoptimizer/LICENSE.md', import.meta.url), 'utf8')),
);
sections.push(
  'Recast / Detour (C++)\n' +
    (await readFile(new URL('recast-license.txt', import.meta.url), 'utf8')),
);
sections.push(
  'web-ifc · That Open Company · v0.0.81 · MPL-2.0\nCódigo-fonte: https://github.com/ThatOpen/engine_web-ifc · https://www.npmjs.com/package/web-ifc/v/0.0.81\n' +
    (await readFile(new URL('../node_modules/web-ifc/LICENSE.md', import.meta.url), 'utf8')),
);
await writeFile(
  new URL('../public/TERCEIROS.txt', import.meta.url),
  sections.join('\n\n------------------------------------\n\n'),
);
