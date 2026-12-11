import { mkdir, copyFile, rm } from 'node:fs/promises';
const files = [
  'index.html', 'styles.css', 'app.js', 'spatial-scene.js', 'spatial-pieces.js', 'table-layout.js', 'table-loupe.js',
  'engine.js', 'ai.js', 'ai-worker.js', 'pieces.js', 'lessons.js', 'session.js',
  'README.md', 'RULES.md', '.nojekyll',
];
await rm('dist', {recursive:true, force:true});
await mkdir('dist');
for (const file of files) await copyFile(file, `dist/${file}`);
console.log(`Built ${files.length} static files in dist/.`);
