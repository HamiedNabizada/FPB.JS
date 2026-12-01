const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

/**
 * The service worker of the web app (041): app/sw.js with the files of this
 * build and a version, as dist/web/sw.js.
 */

/**
 * The files the service worker keeps: everything of the build except maps,
 * licence texts and itself; of dist/css only the two style sheets the page
 * links (the others are for library hosts, and one file missing on a server
 * would stop the whole cache).
 */
function offlineFileList(names) {
  return names
    .filter((name) => !/\.map$/.test(name) && name !== 'sw.js' && !/LICENSE/.test(name))
    .filter((name) => !name.startsWith('../') || name === '../css/fpbjs.css' || name === '../css/dark-mode.css')
    .sort();
}

/**
 * The version: a hash over the names and contents of every kept file. The
 * hash of the compilation leaves out the files copied in (style sheets,
 * examples, icons), so a release that changed only those never reached the
 * users (final review of 041).
 *
 * @param {Object<string, string|Buffer>} contents by file name
 */
function versionOf(contents) {
  const hash = crypto.createHash('sha256');
  Object.keys(contents).sort().forEach((name) => {
    hash.update(name);
    hash.update('\0');
    hash.update(contents[name]);
    hash.update('\0');
  });
  return hash.digest('hex').slice(0, 20);
}

/** The webpack plugin: emits sw.js after every other file is in place */
const OfflineFiles = {
  apply(compiler) {
    const { Compilation, sources } = compiler.webpack;
    compiler.hooks.thisCompilation.tap('OfflineFiles', (compilation) => {
      compilation.hooks.processAssets.tap({ name: 'OfflineFiles', stage: Compilation.PROCESS_ASSETS_STAGE_REPORT }, (assets) => {
        const files = offlineFileList(Object.keys(assets));
        const contents = {};
        files.forEach((name) => {
          contents[name] = assets[name].source();
        });
        const template = fs.readFileSync(path.join(__dirname, '..', 'app', 'sw.js'), 'utf8');
        const source = template
          .replace("'__FPBJS_VERSION__'", JSON.stringify(versionOf(contents)))
          .replace('__FPBJS_FILES__', JSON.stringify(files, null, 2));
        compilation.emitAsset('sw.js', new sources.RawSource(source));
      });
    });
  }
};

module.exports = { OfflineFiles, offlineFileList, versionOf };
