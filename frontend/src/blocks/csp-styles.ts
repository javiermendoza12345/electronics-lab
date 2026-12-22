import * as Blockly from 'blockly/core';

/**
 * Estilos de Blockly sin etiquetas `<style>`, que la política de seguridad de contenidos
 * (`style-src 'self'`) bloquea. El mismo texto se carga como hoja construida
 * (`adoptedStyleSheets`), igual que hace el editor de código.
 */

export const RENDERER = 'elab';
export const MEDIA = `${import.meta.env.BASE_URL}blockly/`;

const sheets = new Map<string, CSSStyleSheet>();

function setSheet(key: string, css: string): void {
  let sheet = sheets.get(key);
  if (!sheet) {
    sheet = new CSSStyleSheet();
    sheets.set(key, sheet);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }
  sheet.replaceSync(css);
}

/**
 * CSS común de Blockly. La biblioteca solo sabe insertarlo en el documento: se le da un árbol
 * que no está en la página (ahí el navegador no lo aplica ni lo bloquea) y se lee el texto.
 */
function commonCss(): string {
  const root = document.createElement('div').attachShadow({ mode: 'open' });
  const container = root.appendChild(document.createElement('div'));
  Blockly.Css.inject(container, true, MEDIA);
  const css = root.querySelector('style')?.textContent ?? '';
  // Cursores del sistema en vez de los archivos .cur de Blockly.
  return css.replace(/url\("[^"]*handclosed\.cur"\),\s*auto/g, 'grabbing').replace(/url\("[^"]*handdelete\.cur"\),\s*auto/g, 'no-drop');
}

class Constants extends Blockly.zelos.ConstantProvider {
  protected override injectCSS_(_root: Document | ShadowRoot, selector: string): void {
    setSheet(selector, this.getCSS_(selector).join('\n'));
  }

  /** Un hueco que admite números y también verdadero/falso se dibuja redondo, como los de número. */
  override shapeFor(connection: Blockly.RenderedConnection) {
    const check = connection.getCheck() ?? connection.targetConnection?.getCheck();
    if (this.ROUNDED && check && check.length > 1 && check.includes('Boolean')) return this.ROUNDED;
    return super.shapeFor(connection);
  }
}

/** Los bloques redondeados de Scratch (zelos) con los estilos permitidos. */
class Renderer extends Blockly.zelos.Renderer {
  protected override makeConstants_(): Blockly.zelos.ConstantProvider {
    return new Constants();
  }
}

let installed = false;

export function installStyles(): void {
  if (installed) return;
  installed = true;
  setSheet('common', commonCss());
  Blockly.blockRendering.register(RENDERER, Renderer);
}
