import { serializeModel } from '../export/serializeModel.js';

import { findForeignLinks, buildFpdElementIndex, amlLinkList } from './foreignLinks.js';
import AmlLinks from '../context-pad/AmlLinks';
import { isAmlText } from './detect.js';
import { readingNotes } from './readingNotes.js';
import { unpackAmlx, packAmlx, toBase64, fromBase64, savedDocument } from './amlxPackage.js';

/**
 * AutomationML import and export (feature 028).
 *
 * An AML file may hold more than the FPD process: other hierarchies,
 * libraries, attributes and links of its own. FPB.js works on its JSON model,
 * so on import this service keeps the text of the file and the FPD hierarchy
 * it came from (the source). The AML export writes the current model into
 * that text (UpdateInPlace of the mapper) and keeps everything else; without a
 * source it writes a new file. The source lasts until the next import or New
 * model, and goes into the browser backup (Autosave) with the model.
 *
 * The engine and the mapper are loaded on first use (a chunk of their own in
 * the web app).
 *
 * Events: `aml.sourceChanged` { source } when the kept file changes,
 * `aml.indexChanged` { index, overview } when the foreign content per element
 * and the overview of the file are known, `aml.importNotes` { notes } with the
 * notes of an AML import for the import report.
 */
export default function AmlSupport(eventBus, fpbjs, translate) {
  this._translate = translate;
  this._eventBus = eventBus;
  this._fpbjs = fpbjs;
  this._source = null;
  this._index = null;
  this._overview = null;
  // what deleting an element removes from the file, per layer (B19)
  this._links = null;
  this._pendingSource = null;
  // index and overview an import has built already, for the source it brings
  this._prebuilt = null;
  // the kept file before the running import, put back if the import fails
  this._beforeImport = null;

  const self = this;

  // Every import replaces the model: an AML import (or a restored backup)
  // brings its source along, any other import drops the kept file
  eventBus.on('FPBJS.import', 2000, function (event) {
    const source = event && event.amlSource ? event.amlSource : null;
    const prebuilt = self._prebuilt && self._prebuilt.source === source ? self._prebuilt : null;
    self._prebuilt = null;
    self._beforeImport = {
      source: self._source,
      built: self._index ? { index: self._index, overview: self._overview, links: self._links } : null
    };
    self._setSource(source, prebuilt);
  });

  // The importer refuses invalid content while FPBJS.import runs and keeps
  // the model it had: that model keeps its file too
  eventBus.on('import.error', function () {
    const before = self._beforeImport;
    if (before) {
      self._beforeImport = null;
      self._setSource(before.source, before.built);
    }
  });

  // after the importer: an import that got this far went through
  eventBus.on('FPBJS.import', 1, function () {
    self._beforeImport = null;
  });

  eventBus.on('model.new', function () {
    self._setSource(self._pendingSource);
    self._pendingSource = null;
  });
}

AmlSupport.$inject = ['eventBus', 'fpbjs', 'translate'];

/**
 * Loads engine and mapper once. amlIndex.js imports the engine, so it comes
 * along here: a static import of it would put the engine into the vendors
 * chunk, which every page loads at the start (tests/unit/build/amlEngineChunk.test.js).
 */
AmlSupport.prototype._load = function () {
  if (!this._loading) {
    this._loading = Promise.all([
      import(/* webpackChunkName: "aml" */ 'amlengine-js'),
      import(/* webpackChunkName: "aml" */ './mapper/CaexToFpbJson.js'),
      import(/* webpackChunkName: "aml" */ './mapper/FpbJsonToCaex.js'),
      import(/* webpackChunkName: "aml" */ './amlIndex.js')
    ]).then(([engine, toJson, toCaex, amlIndex]) => ({ engine, toJson, toCaex, amlIndex }));
    // a failed load may be retried
    this._loading.catch(() => {
      this._loading = null;
    });
  }
  return this._loading;
};

/** Is an AML file kept for the next AML export? */
AmlSupport.prototype.hasSource = function () {
  return !!this._source;
};

/**
 * The kept file: `{ text, fileName, hierarchyId, hierarchyName }` or null.
 * `hierarchyId` is null for a file without FPD content (the export adds one).
 */
AmlSupport.prototype.getSource = function () {
  return this._source;
};

/**
 * Foreign content per FPB element id of the kept file, or null while it is
 * not known: `Map<id, { attributes, interfaces, links }>`.
 */
AmlSupport.prototype.getIndex = function () {
  return this._index;
};

/** The foreign content of one element, or null */
AmlSupport.prototype.getForeignContent = function (elementId) {
  return this._index ? this._index.get(elementId) || null : null;
};

/**
 * The links of the kept file the AML export removes with an element, per
 * layer and element of the diagram (B19), as the plugin hands them over
 * (setAmlLinks); null while not known. The delete question names them.
 *
 * @return {AmlLinks|null}
 */
AmlSupport.prototype.getLinks = function () {
  return this._links;
};

/**
 * Everything in the kept file, or null while it is not known: hierarchies,
 * libraries, external references and the elements with foreign content
 * (see buildAmlOverview), with the file name.
 */
AmlSupport.prototype.getOverview = function () {
  return this._overview;
};

AmlSupport.prototype._setSource = function (source, prebuilt = null) {
  this._source = source || null;
  this._index = null;
  this._overview = null;
  this._links = null;
  this._eventBus.fire('aml.sourceChanged', { source: this._source });
  if (!this._source) {
    return;
  }
  if (prebuilt) {
    this._useIndex(prebuilt);
    return;
  }
  const indexed = this._source;
  this._buildIndex(indexed).then((built) => {
    if (this._source === indexed) {
      this._useIndex(built);
    }
  }).catch(() => {
    // the index is a help; import and export work without it
  });
};

AmlSupport.prototype._useIndex = function ({ index, overview, links }) {
  this._index = index;
  this._overview = overview;
  this._links = links || null;
  this._eventBus.fire('aml.indexChanged', { index, overview });
};

AmlSupport.prototype._buildIndex = function (source) {
  return this._load().then(({ engine, toJson, amlIndex }) => {
    const doc = engine.CAEXDocument.loadFromString(source.text);
    const found = toJson.findFpdInstanceHierarchies(doc);
    const ih = source.hierarchyId ? found.find((h, i) => hierarchyKey(h, i) === source.hierarchyId) || null : null;
    return describe(amlIndex, doc, ih, found, source);
  });
};

/**
 * Read an AML text: its FPD hierarchies (`[{ id, name }]`). Rejects when the
 * text is no AML file.
 */
AmlSupport.prototype.inspect = function (text) {
  return this._load().then(({ engine, toJson }) => {
    const doc = parse(engine, text);
    return toJson.findFpdInstanceHierarchies(doc).map((ih, i) => ({ id: hierarchyKey(ih, i), name: ih.name }));
  });
};

/**
 * Import an AML text. With `hierarchyId` that FPD hierarchy, else the first;
 * a file without FPD content opens an empty model, and the AML export adds
 * the process to that file.
 *
 * @return {Promise<{ hierarchies: Array, hierarchy: object|null }>}
 */
/**
 * The main document of an AutomationML package (.amlx, 042) and the package
 * itself, as text for the kept file: `{ text, package: { data, rootUri } }`.
 */
AmlSupport.prototype.unpack = function (bytes) {
  return this._load().then(({ engine }) => {
    const { text, rootUri, signed } = unpackAmlx(engine, bytes);
    return { text, package: { data: toBase64(bytes), rootUri, signed } };
  });
};

AmlSupport.prototype.importAml = function (text, options = {}) {
  const fileName = options.fileName || 'model.aml';
  // the package the file came in (042): its other parts go back into it
  const pack = options.package || null;
  return this._load().then(({ engine, toJson, amlIndex }) => {
    const doc = parse(engine, text);
    const found = toJson.findFpdInstanceHierarchies(doc);
    const hierarchies = found.map((ih, i) => ({ id: hierarchyKey(ih, i), name: ih.name }));

    if (!found.length) {
      this._pendingSource = { text, fileName, hierarchyId: null, hierarchyName: null, package: pack };
      this._fpbjs.newModel();
      this._eventBus.fire('import.report', {
        warnings: [{
          message: this._translate('The AML file contains no FPD process. FPB.js starts with an empty model.'),
          details: null,
          hint: this._translate('Exporting as AML adds the process to this file and keeps everything else in it.')
        }]
      });
      return { hierarchies, hierarchy: null };
    }

    const index = options.hierarchyId ? found.findIndex((h, i) => hierarchyKey(h, i) === options.hierarchyId) : 0;
    const ih = found[index];
    if (!ih) {
      throw new Error('The AML file has no FPD hierarchy with the id ' + options.hierarchyId);
    }
    const result = toJson.convertCaexToFpbJson(doc, ih);
    const hierarchy = { id: hierarchyKey(ih, index), name: ih.name };
    const amlSource = { text, fileName, hierarchyId: hierarchy.id, hierarchyName: hierarchy.name, package: pack };

    // the document is loaded already: index and overview now, and a note for
    // the import report where to find what the file carries beyond FPD
    this._prebuilt = { source: amlSource, ...describe(amlIndex, doc, ih, found, amlSource) };
    // what the mapper changed while reading (B26), then what the file carries beyond FPD
    this._eventBus.fire('aml.importNotes', {
      notes: readingNotes(result.warnings, this._translate)
        .concat(importNotes(this._prebuilt.overview, this._translate))
        .concat(pack && pack.signed ? [signedNote(this._translate)] : [])
    });

    this._eventBus.fire('FPBJS.import', {
      data: JSON.parse(result.value),
      amlSource
    });
    return { hierarchies, hierarchy, warnings: result.warnings };
  });
};

/**
 * The current model as AML. With a kept file the model is written into it
 * and everything else stays; without one a new file is written. The result
 * becomes the kept file, so the next export builds on it.
 *
 * With `{ package: true }` the result is an AutomationML package (.amlx,
 * 042): the package the model came in with its other parts kept, else a new
 * one with the main document alone. Without it, the main document as .aml.
 *
 * @return {Promise<{ bytes: Uint8Array, text: string, fileName: string, warnings: string[], removedLinks: string[] }>}
 */
AmlSupport.prototype.exportAml = function (options = {}) {
  this._eventBus.fire('dataStore.updateAll', {});
  const processes = this._fpbjs.getProcesses() || [];
  if (!processes.length) {
    return Promise.reject(new Error('The model is empty: there is no process to export.'));
  }
  const json = serializeModel(processes, { indent: 0 });
  const source = this._source;

  return this._load().then(({ engine, toJson, toCaex }) => {
    let result;
    let hierarchy = null;
    if (source) {
      const doc = parse(engine, source.text);
      const ih = source.hierarchyId ? findHierarchy(toJson, doc, source.hierarchyId) : null;
      result = toCaex.updateInPlace(doc, json, ih || undefined);
      if (ih) {
        hierarchy = { id: source.hierarchyId, name: ih.name };
      } else {
        // a file without FPD content has one now
        const all = toJson.findFpdInstanceHierarchies(result.value);
        const target = all[all.length - 1] || null;
        hierarchy = target ? { id: hierarchyKey(target, all.length - 1), name: target.name } : null;
      }
    } else {
      result = toCaex.convertFpbJsonToCaex(json);
      const target = toJson.findFpdInstanceHierarchies(result.value)[0] || null;
      hierarchy = target ? { id: hierarchyKey(target, 0), name: target.name } : null;
    }

    // always UTF-8, also for a file that came as UTF-16 (B29)
    const { bytes: documentBytes, text } = savedDocument(result.value);
    // without a kept file, the name the user chose (final review of 042)
    const keptName = source ? source.fileName : (options.fileName || 'fpb-export.aml');
    const baseName = keptName.replace(/\.amlx?$/i, '');
    let pack = source ? source.package || null : null;
    let bytes = documentBytes;
    // the name of what goes out: .aml for the main document alone
    let fileName = pack ? baseName + '.aml' : keptName;
    // the name of the kept file: a package stays the file to save into
    let sourceName = keptName;
    let signatureRemoved = false;
    if (options.package) {
      // the main document into its package, every other part stays (042)
      const packed = packAmlx(engine, {
        text,
        packageBytes: pack ? fromBase64(pack.data) : null,
        rootUri: pack ? pack.rootUri : null,
        fileName: baseName + '.amlx',
        withReport: true
      });
      bytes = packed.bytes;
      signatureRemoved = packed.signatureRemoved;
      pack = { data: toBase64(bytes), rootUri: packed.rootUri, signed: false };
      fileName = baseName + '.amlx';
      sourceName = fileName;
    }

    this._setSource({
      text,
      fileName: sourceName,
      hierarchyId: hierarchy ? hierarchy.id : null,
      hierarchyName: hierarchy ? hierarchy.name : null,
      package: pack
    });

    return {
      bytes,
      text,
      fileName,
      signatureRemoved,
      warnings: result.warnings,
      removedLinks: result.warnings.filter((w) => w.startsWith('Removed link '))
    };
  });
};

/** CAEXDocument of a text, or an error that says what is wrong */
function parse(engine, text) {
  // the engine reads any XML; only a CAEXFile is AML
  if (!isAmlText(text)) {
    throw new Error('The file is no AutomationML (CAEX) document.');
  }
  let doc = null;
  try {
    doc = engine.CAEXDocument.loadFromString(text);
  } catch (error) {
    throw new Error('The file could not be read as AutomationML: ' + (error && error.message || error));
  }
  if (!doc || !doc.caexFile) {
    throw new Error('The file is no AutomationML (CAEX) document.');
  }
  return doc;
}

/** Index and overview of a loaded document (amlIndex: the module amlIndex.js) */
function describe(amlIndex, doc, ih, found, source) {
  const index = amlIndex.buildAmlIndex(doc, ih);
  const overview = Object.assign(amlIndex.buildAmlOverview(doc, ih, index, found), { fileName: source.fileName });
  const links = new AmlLinks();
  links.set(ih ? amlLinkList(findForeignLinks(doc, ih), buildFpdElementIndex(ih)) : []);
  return { index, overview, links };
}

/**
 * A signed package (final review of 042): the signature covers the main
 * document, which saving changes; FPB.js takes it out then
 */
function signedNote(translate) {
  return {
    message: translate('The package is signed. Saving it from FPB.js changes the main document and removes the signature, which would no longer match.'),
    details: null,
    hint: translate('Sign the package again afterwards with the tool that signed it.')
  };
}

/** Notes for the import report: which elements carry more than FPD */
function importNotes(overview, translate) {
  const elements = overview.elements;
  if (!elements.length) {
    return [];
  }
  const names = elements.slice(0, 5).map((e) => e.name).join(', ') + (elements.length > 5 ? ', …' : '');
  return [{
    message: elements.length === 1
      ? translate('1 element carries more from the AML file: {names}.', { names })
      : translate('{count} elements carry more from the AML file: {names}.', { count: elements.length, names }),
    details: null,
    hint: translate('Select one to see it under "AML (read only)" in the properties panel. "AML file" in the options lists everything the file holds.')
  }];
}

function findHierarchy(toJson, doc, id) {
  return toJson.findFpdInstanceHierarchies(doc).find((ih, i) => hierarchyKey(ih, i) === id) || null;
}

/**
 * How FPB.js names an FPD hierarchy of a file: its ID, and for one without an
 * ID (CAEX allows that; the second views of Showcase B and C have none) its
 * place among the FPD hierarchies. The file is not changed.
 */
function hierarchyKey(ih, index) {
  return ih.id || ('#' + index);
}
