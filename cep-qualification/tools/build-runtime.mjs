import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';

const modulePath = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(modulePath), '..');
const canonicalSource = path.join(root, 'stack', 'native-typescript');
const defaultDestination = path.join(root, 'dist');

function walk(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(absolute) : [absolute];
  });
}

function assertOneWayDestination(sourceRoot, destinationRoot) {
  const source = path.resolve(sourceRoot);
  const destination = path.resolve(destinationRoot);
  if (destination === source || destination.startsWith(`${source}${path.sep}`)) {
    throw Error(`CANONICAL_SOURCE_WRITE_FORBIDDEN:${destination}`);
  }
}

let generatedWriteSequence = 0;
// A live proof server and Node module readers may hold generated files on Windows.
// Leave identical files alone and publish changed files without a partial-body window.
function writeGeneratedFile(output, content) {
  const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  if (fs.existsSync(output) && fs.readFileSync(output).equals(bytes)) return false;
  const temporary = `${output}.cep-${process.pid}-${++generatedWriteSequence}.tmp`;
  try {
    fs.writeFileSync(temporary, bytes, { flag: 'wx' });
    fs.renameSync(temporary, output);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
  return true;
}

export function buildRuntime({ sourceRoot = canonicalSource, destinationRoot = defaultDestination } = {}) {
  const source = path.resolve(sourceRoot);
  const destination = path.resolve(destinationRoot);
  assertOneWayDestination(source, destination);

  const sourceFiles = walk(source).filter((file) => file.endsWith('.ts')).sort();
  const assetFiles = walk(source).filter((file) => file.endsWith('.css')).sort();
  const expectedJs = new Set(sourceFiles.map((file) => path.relative(source, file).replace(/\.ts$/, '.js')));
  let removedStale = 0;

  for (const output of walk(destination).filter((file) => file.endsWith('.js'))) {
    const relative = path.relative(destination, output);
    if (!expectedJs.has(relative)) {
      fs.rmSync(output, { force: true });
      removedStale += 1;
    }
  }

  let written = 0;
  for (const input of sourceFiles) {
    const relative = path.relative(source, input).replace(/\.ts$/, '.js');
    const output = path.join(destination, relative);
    const original = fs.readFileSync(input, 'utf8');
    // Strip-only preserves the width of erased type declarations as spaces.
    // Normalize only erased lines; authored whitespace inside JS strings stays exact.
    const originalLines = original.split('\n');
    const generated = stripTypeScriptTypes(original, { mode: 'strip' }).split('\n')
      .map((line, index) => !line.trim() && originalLines[index]?.trim() ? (line.endsWith('\r') ? '\r' : '') : line).join('\n');
    fs.mkdirSync(path.dirname(output), { recursive: true });
    if (writeGeneratedFile(output, generated)) written += 1;
  }

  let copiedAssets = 0;
  for (const input of assetFiles) {
    const relative = path.relative(source, input);
    const output = path.join(destination, relative);
    fs.mkdirSync(path.dirname(output), { recursive: true });
    if (writeGeneratedFile(output, fs.readFileSync(input))) copiedAssets += 1;
  }

  const markdownPackage = path.dirname(fileURLToPath(import.meta.resolve('marked/package.json')));
  const markdownVendor = path.join(destination, 'vendor', 'marked');
  fs.mkdirSync(markdownVendor, { recursive: true });
  for (const [source, output] of [['lib/marked.esm.js', 'marked.mjs'], ['LICENSE', 'LICENSE']]) {
    if (writeGeneratedFile(path.join(markdownVendor, output), fs.readFileSync(path.join(markdownPackage, source)))) copiedAssets += 1;
  }
  const mathPackage = path.join(root, 'support', 'vendor', 'katex');
  const mathVendor = path.join(destination, 'vendor', 'katex');
  fs.mkdirSync(mathVendor, { recursive: true });
  for (const [source, output] of [['katex.min.cjs', 'katex.min.mjs'], ['LICENSE', 'LICENSE']]) {
    if (writeGeneratedFile(path.join(mathVendor, output), fs.readFileSync(path.join(mathPackage, source)))) copiedAssets += 1;
  }

  return {
    pass: true,
    authority: 'CANONICAL_SOURCE_TO_GENERATED_ONLY',
    source: path.relative(root, source).replaceAll(path.sep, '/'),
    destination: path.relative(root, destination).replaceAll(path.sep, '/'),
    written,
    processed: sourceFiles.length,
    copiedAssets,
    removedStale
  };
}

const invokedAsScript = process.argv[1] && path.resolve(process.argv[1]) === modulePath;
if (invokedAsScript) console.log(JSON.stringify(buildRuntime(), null, 2));
