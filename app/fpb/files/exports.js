import { fill } from '../i18n/language';
import { markText } from '../i18n/markText';
import XMLMapper from '../xml/XMLMapper.js';
import { serializeModel } from '../export/serializeModel.js';
import { exportPNG } from '../export/PngExporter.js';
import { exportPDF, exportMultiLayerPDF } from '../export/PdfExporter.js';
import { renderLayers } from '../export/renderLayers.js';
import { collectProcessShapes } from '../help/processShapes.js';
import { embedModel } from '../embed/index.js';
import { packText } from '../share/codec.js';

/**
 * The content of an export (016e V10), apart from where it goes.
 *
 * Model data: JSON of the whole model, the current layer or the selected
 * elements, with or without layout; VDI 3682 XML and AutomationML always of
 * the whole model. Pictures: SVG and PNG of the current layer, PDF of all
 * layers. The pictures go through fpbjs.saveSVG at the time of the call.
 *
 * @param {Object} fpbjs the modeler
 * @param {{ format: string, scope?: 'model'|'layer'|'selection', layout?: boolean, embed?: boolean }} choices
 *   `embed`: SVG, PNG and PDF carry the whole model with its layout (034)
 * @return {Promise<{ data: string|Blob|Uint8Array, extension: string, mime: string, eventData?: *, wholeModel: boolean, removedLinks?: string[], reduced?: number|null }>}
 *   `wholeModel`: the file holds the whole model with its layout;
 *   `reduced`: PNG and PDF, the share of the usual resolution when a layer
 *   was too large for it (038), else null
 */
export async function exportContent(fpbjs, { format, scope = 'model', layout = true, embed = false, fileName = null }) {
  fpbjs.get('eventBus').fire('dataStore.updateAll', {});

  // XML, AML and PDF need a process; an empty model failed with the words of
  // the converters ("No project data found in JSON", a TypeError for PDF)
  if (['xml', 'aml', 'amlx', 'pdf'].includes(format) && !(fpbjs.getProcesses() || []).some((entry) => entry && entry.process)) {
    const translate = fpbjs.get('translate', false) || fill;
    const message = translate(markText('The model is empty: there is no process to export.'));
    throw new Error(message);
  }

  if (format === 'json') {
    const text = serializeModel(modelData(fpbjs, scope), { withLayout: layout });
    return { data: text, extension: 'json', mime: 'application/json', eventData: JSON.parse(text), wholeModel: scope === 'model' && layout };
  }
  if (format === 'xml') {
    const text = await new XMLMapper().convertToXML(fpbjs.getProcesses(), { withLayout: layout });
    return { data: text, extension: 'xml', mime: 'application/xml', eventData: text, wholeModel: layout };
  }
  if (format === 'aml' || format === 'amlx') {
    // amlx: an AutomationML package with the process as main document (042)
    const result = await fpbjs.get('amlSupport').exportAml({
      package: format === 'amlx',
      // a new package is named as the file the user chose (final review of 042)
      fileName: fileName ? fileName + '.' + format : undefined
    });
    return {
      data: result.bytes,
      extension: format,
      mime: format === 'amlx' ? 'application/zip' : 'application/xml',
      // a host gets the package itself, not its main document (final review of 042)
      eventData: format === 'amlx' ? result.bytes : result.text,
      wholeModel: true,
      removedLinks: result.removedLinks
    };
  }
  // the model a picture carries (034), when asked
  const modelText = embed && ['svg', 'png', 'pdf'].includes(format)
    ? serializeModel(fpbjs.getProcesses(), { withLayout: true, indent: 0 })
    : null;
  if (format === 'svg') {
    const svg = await currentSvg(fpbjs);
    return { data: modelText ? await embedModel('svg', svg, modelText) : svg, extension: 'svg', mime: 'image/svg+xml', wholeModel: false };
  }
  // the smallest share of the usual resolution a picture had to take (038)
  let reduced = null;
  const onReduced = (share) => {
    reduced = reduced === null ? share : Math.min(reduced, share);
  };
  if (format === 'png') {
    const png = dataUrlToBlob(await exportPNG(await currentSvg(fpbjs), { scale: 2, onReduced }));
    return { data: modelText ? await embedModel('png', png, modelText) : png, extension: 'png', mime: 'image/png', wholeModel: false, reduced };
  }
  if (format === 'pdf') {
    const shapes = collectProcessShapes(fpbjs.getProjectDefinition());
    const rendered = await renderLayers(fpbjs, shapes, async () => exportPNG(await currentSvg(fpbjs), { scale: 2, onReduced }));
    const layers = rendered.map((layer) => ({ name: layer.name, pngDataUrl: layer.image }));
    const translate = fpbjs.get('translate', false) || fill;
    const subject = translate('VDI 3682 Formalized Process Description');
    const model = modelText ? await packText(modelText) : undefined;
    const blob = layers.length === 1
      ? exportPDF(layers[0].pngDataUrl, { title: layers[0].name || translate('FPB Diagram'), subject, model })
      : exportMultiLayerPDF(layers, { title: translate('FPB Diagram'), subject, model });
    return { data: blob, extension: 'pdf', mime: 'application/pdf', wholeModel: false, reduced };
  }
  throw new Error(`Unsupported export format: ${format}`);
}

/** The data of a scope: the whole model, the layer on the canvas or the selection */
function modelData(fpbjs, scope) {
  let data;
  if (scope === 'model') {
    data = fpbjs.getProcesses();
  } else {
    const rootId = fpbjs.get('canvas').getRootElement().id;
    data = scope === 'layer' ? layerModel(fpbjs, rootId) : fpbjs.getSelectedElements(rootId);
  }
  if (data === undefined) {
    throw new Error('No data available for export');
  }
  return data;
}

/**
 * The layer on the canvas as a model of its own, so that the file opens again
 * (Testrunde 2026-11-07, the user: "Öffnebares Modell"): the project, then the
 * layer as its top layer. Its operators lose the layers below, which stay out.
 */
function layerModel(fpbjs, rootId) {
  const layer = fpbjs.getProcess(rootId);
  if (!layer) {
    return undefined;
  }
  const copy = (value) => JSON.parse(serializeModel(value, { indent: 0 }));
  const entry = copy(layer);
  const project = Object.assign(copy(fpbjs.getProcesses()).find((e) => e.$type === 'fpb:Project'), { entryPoint: rootId });
  Object.assign(entry.process, { parent: project, isDecomposedProcessOperator: null, consistsOfProcesses: [] });
  (entry.elementDataInformation || []).forEach((data) => {
    delete data.decomposedView;
  });
  return [project, entry];
}

function currentSvg(fpbjs) {
  return new Promise((resolve, reject) => {
    fpbjs.saveSVG({}, (error, svg) => {
      if (error) {
        reject(error);
      } else if (!svg) {
        reject(new Error('SVG generation returned empty result'));
      } else {
        resolve(svg);
      }
    });
  });
}

function dataUrlToBlob(url) {
  const [head, body] = url.split(',');
  const mime = /^data:([^;,]+)/.exec(head)[1];
  const bytes = atob(body);
  const array = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    array[i] = bytes.charCodeAt(i);
  }
  return new Blob([array], { type: mime });
}
