import InfoDialog from './InfoDialog';

/**
 * The dialog "FPB.js Information" (016e V6, V14, T5): about, notation,
 * keyboard shortcuts, help. open() shows the tab chosen last, open(tab) that
 * tab ('about', 'notation', 'shortcuts', 'help').
 */
export default function Info(fpbDialogs, translate, config, injector) {
  this._dialogs = fpbDialogs;
  this._translate = translate;
  this._config = config || {};
  this._injector = injector;
  this._tab = 'about';
}

Info.$inject = ['fpbDialogs', 'translate', 'config', 'injector'];

/**
 * What the host offers, for the sixth of the first steps in Help (033): the
 * list of findings and saving with Ctrl+S (the plugin does both itself)
 */
Info.prototype.offers = function () {
  const validation = this._injector.get('fpbValidation', false);
  return {
    check: Boolean(validation && validation.hasList()),
    save: this._config.files !== false
  };
};

Info.prototype.open = function (tab) {
  if (tab) {
    this._tab = tab;
  }
  return this._dialogs.open(InfoDialog, {
    translate: this._translate,
    initialTab: this._tab,
    offers: this.offers(),
    onTab: (chosen) => {
      this._tab = chosen;
    }
  }, { className: 'fpb-dialog--wide fpb-info-dialog' });
};
