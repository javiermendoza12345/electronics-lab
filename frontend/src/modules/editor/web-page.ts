/**
 * Páginas que sirven las placas simuladas. El HTML lo escribe el programa de un proyecto, que
 * puede venir de otra persona, así que no se inserta tal cual: se copia elemento a elemento a
 * un shadow root, solo con las etiquetas y los atributos de estas listas. No se ejecuta JavaScript
 * ni se carga nada de fuera. Los estilos van por CSSOM, que la política de seguridad permite.
 */
const TAGS = new Set(
  'a abbr article aside b big blockquote body br button caption center code col colgroup datalist dd del details dfn div dl dt em fieldset figcaption figure font footer form h1 h2 h3 h4 h5 h6 header hr html i img input ins kbd label legend li main mark meter nav ol optgroup option output p pre progress q s samp section select small span strong sub summary sup table tbody td textarea tfoot th thead time tr u ul var'.split(' '),
);
/** Etiquetas que se quitan con todo su contenido; de las demás desconocidas se conserva lo de dentro. */
const REMOVED = new Set('script style template iframe object embed noscript head title link meta base svg math video audio canvas'.split(' '));
const ATTRIBUTES = new Set(
  'align alt bgcolor border cellpadding cellspacing checked class color cols colspan dir disabled face for height high id label lang list low max maxlength min minlength multiple name open optimum pattern placeholder readonly required role rows rowspan selected size span start step title type valign value width'.split(' '),
);

const BASE_CSS = ':host { all: initial; display: block; min-height: 100%; background: #fff; color: #000; color-scheme: light; font: 16px serif; } html, body { display: block; } html { min-height: 100%; overflow: auto; } a { color: #0000ee; text-decoration: underline; cursor: pointer; }';

export interface PageInfo {
  readonly title: string;
  /** La página trae JavaScript, que no se ejecuta. */
  readonly scripts: boolean;
  /** Recarga pedida con `<meta http-equiv="refresh">`. */
  readonly refresh: { readonly seconds: number; readonly url: string } | null;
}

export interface Navigation {
  readonly url: string;
  readonly method: 'GET' | 'POST';
  readonly body?: string;
}

/** Contenido de `<meta http-equiv="refresh">`: `5` o `5; url=/otra`. */
export function parseRefresh(content: string): PageInfo['refresh'] {
  const [delay = '', ...rest] = content.split(/[;,]/);
  const seconds = Number.parseFloat(delay);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  const target = rest.join(';').trim().replace(/^url\s*=\s*/i, '');
  return { seconds, url: target.replace(/^(['"])(.*)\1$/, '$2') };
}

/** Destino de un formulario con sus campos: en la dirección (GET) o en el cuerpo (POST). */
export function formNavigation(action: string, method: string, fields: URLSearchParams): Navigation {
  if (method.toLowerCase() === 'post') return { url: action, method: 'POST', body: fields.toString() };
  const [path = ''] = action.split(/[?#]/);
  return { url: `${path}?${fields.toString()}`, method: 'GET' };
}

function sheet(css: string): CSSStyleSheet {
  const s = new CSSStyleSheet();
  s.replaceSync(css);
  return s;
}

function copyAttributes(from: Element, to: HTMLElement): void {
  for (const { name, value } of from.attributes) {
    if (ATTRIBUTES.has(name) || name.startsWith('aria-') || name.startsWith('data-')) to.setAttribute(name, value);
    else if (name === 'style') to.style.cssText = value;
    else if (name === 'src' && /^data:image\//i.test(value)) to.setAttribute(name, value);
  }
}

/** Dibuja una página en `root` y avisa de los enlaces y formularios que se usen. */
export function renderPage(root: ShadowRoot, html: string, onNavigate: (to: Navigation) => void): PageInfo {
  const source = new DOMParser().parseFromString(html, 'text/html');
  const links = new WeakMap<Element, string>();
  const forms = new WeakMap<Element, { readonly action: string; readonly method: string }>();

  const copy = (from: Node, to: Node): void => {
    for (const child of from.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) to.appendChild(document.createTextNode(child.nodeValue ?? ''));
      if (!(child instanceof Element)) continue;
      const tag = child.localName;
      if (REMOVED.has(tag)) continue;
      if (!TAGS.has(tag)) {
        copy(child, to);
        continue;
      }
      const el = document.createElement(tag);
      copyAttributes(child, el);
      const href = child.getAttribute('href');
      if (tag === 'a' && href !== null) {
        links.set(el, href);
        el.setAttribute('href', '#');
      }
      if (tag === 'form') forms.set(el, { action: child.getAttribute('action') ?? '', method: child.getAttribute('method') ?? 'get' });
      if (child.hasAttribute('formaction')) links.set(el, child.getAttribute('formaction') ?? '');
      copy(child, el);
      to.appendChild(el);
    }
  };

  const page = document.createElement('html');
  copyAttributes(source.documentElement, page);
  copy(source.documentElement, page);
  root.replaceChildren(page);
  // Dentro de un shadow root no hay :root.
  root.adoptedStyleSheets = [sheet(BASE_CSS), ...[...source.querySelectorAll('style')].map((s) => sheet((s.textContent ?? '').replace(/:root\b/g, 'html')))];

  // El fondo de <body> cubre toda la ventana, como en un navegador.
  const body = page.querySelector('body');
  if (body && getComputedStyle(page).backgroundColor === 'rgba(0, 0, 0, 0)') page.style.background = getComputedStyle(body).background;

  const follow = (e: Event): void => {
    const link = e.target instanceof Element ? e.target.closest('a') : null;
    if (!link) return;
    // Tampoco se abre en otra pestaña: fuera de la simulación esa dirección no existe.
    e.preventDefault();
    const href = links.get(link);
    if (href === undefined || e.type !== 'click' || /^(javascript|mailto|tel):/i.test(href)) return;
    if (href.startsWith('#')) root.getElementById(href.slice(1))?.scrollIntoView();
    else onNavigate({ url: href, method: 'GET' });
  };
  page.addEventListener('click', follow);
  page.addEventListener('auxclick', follow);
  page.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const { submitter } = e as SubmitEvent;
    const { action, method } = forms.get(form) ?? { action: '', method: 'get' };
    const fields = new URLSearchParams();
    for (const [name, value] of new FormData(form, submitter)) fields.append(name, typeof value === 'string' ? value : value.name);
    onNavigate(formNavigation((submitter && links.get(submitter)) ?? action, method, fields));
  });

  const refresh = [...source.querySelectorAll('meta')].find((m) => m.httpEquiv.toLowerCase() === 'refresh');
  const handlers = [...source.querySelectorAll('*')].some((el) => [...el.attributes].some((a) => /^on/i.test(a.name)));
  return { title: source.title, scripts: handlers || source.querySelector('script') !== null, refresh: refresh ? parseRefresh(refresh.content) : null };
}

/** ¿Hay que dibujar la respuesta como página, o enseñar su texto? */
export const isHtml = (type: string, body: string): boolean => /html/i.test(type) || (type === '' && body.trimStart().startsWith('<'));
