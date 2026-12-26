const FORMAT = 'aspectarus.publications.v1';
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/';
const CHUNK = 2 ** 18; // bytes of the PDF to fetch at a time
const MAX_PIXELS = 2 ** 24; // largest page canvas; phones refuse bigger ones
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4]; // 1 fits the page to the width

function element(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

// The absolute http(s) URL, or undefined for anything else.
function webUrl(value, base) {
  const url = value && URL.parse(value, base);
  return url && /^https?:$/.test(url.protocol) ? url.href : undefined;
}

function link(label, href) {
  const node = element('a', '', label);
  node.href = href;
  node.target = '_blank';
  node.rel = 'noopener noreferrer';
  return node;
}

function message(text) {
  const node = element('p', 'pdf-viewer__message', text);
  node.setAttribute('role', 'status');
  return node;
}

function details(paper, pdf) {
  const links = element('ul');
  const addLink = (label, href) => href && links.append(element('li', '', link(label, href)));
  addLink('Publication record', webUrl(paper.record_url));
  addLink('PDF', pdf);
  for (const { url, kind, access } of paper.sources) {
    const href = webUrl(url);
    if (href && kind === 'pdf' && access === 'external') addLink(`PDF · ${new URL(href).hostname.replace(/^www\./, '')}`, href);
  }

  const nodes = [
    element('h1', '', paper.title),
    element('p', '', [paper.journal, paper.year].filter(Boolean).join(' · ')),
    element('p', '', paper.author_citation),
    links,
  ];
  if (pdf) {
    const { license, license_url } = paper.pdf_asset;
    const href = webUrl(license_url);
    nodes.push(element('p', '', 'PDF licence: ', href ? link(license, href) : license));
  }
  return nodes;
}

// Starts pdf.js's worker. pdf.js would start a module worker, which browsers refuse in a sandboxed frame without
// an origin, but a classic worker that imports the module is allowed. Without a worker, pdf.js uses the page's thread.
function startWorker(pdfjs, signal) {
  const code = `import(${JSON.stringify(pdfjs.GlobalWorkerOptions.workerSrc)}).catch(() => postMessage('failed'));`;
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  const worker = new Worker(url);
  signal.addEventListener('abort', () => worker.terminate());
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
    worker.addEventListener('message', ({ data }) => resolve(data === 'failed' ? undefined : new pdfjs.PDFWorker({ port: worker })), { once: true });
    worker.addEventListener('error', () => resolve(undefined), { once: true });
  }).finally(() => URL.revokeObjectURL(url));
}

// Opens a PDF, fetching only the parts that are needed if the server allows it.
async function openPdf(pdfjs, url, size, signal, onError) {
  const get = async (begin, end) => {
    const response = await fetch(url, { signal, headers: begin === undefined ? {} : { Range: `bytes=${begin}-${end - 1}` } });
    if (!response.ok) throw new Error(`The PDF request failed (${response.status}).`);
    return { partial: response.status === 206, bytes: new Uint8Array(await response.arrayBuffer()) };
  };
  const [worker, { partial, bytes }] = await Promise.all([
    startWorker(pdfjs, signal),
    // A browser may refuse a cross-origin range request, so fall back to the whole file.
    get(0, Math.min(CHUNK, size)).catch(() => get()),
  ]);
  signal.throwIfAborted();

  const options = {
    worker,
    cMapUrl: `${PDFJS}cmaps/`,
    iccUrl: `${PDFJS}iccs/`,
    standardFontDataUrl: `${PDFJS}standard_fonts/`,
    wasmUrl: `${PDFJS}wasm/`,
    useWorkerFetch: true,
  };
  if (partial) {
    options.range = new pdfjs.PDFDataRangeTransport(size, bytes, true);
    options.range.requestDataRange = (begin, end) => get(begin, end).then(
      (part) => { if (!signal.aborted) options.range.onDataRange(begin, part.bytes); },
      onError,
    );
    options.rangeChunkSize = CHUNK;
    options.disableAutoFetch = true;
  } else {
    options.data = bytes;
  }
  const task = pdfjs.getDocument(options);
  signal.addEventListener('abort', () => task.destroy());
  return task.promise;
}

// Fills pane with a toolbar and the PDF's pages. Pages are drawn when they come near the visible area.
async function showPdf(pane, url, paper, signal) {
  pane.replaceChildren(message('Loading PDF…'));
  const fail = (error) => {
    if (signal.aborted) return;
    console.error(error);
    pane.ariaBusy = 'false';
    pane.replaceChildren(message('The PDF could not be shown here. Use the PDF link instead.'));
  };

  try {
    const pdfjs = await import(`${PDFJS}legacy/build/pdf.min.mjs`);
    signal.throwIfAborted();
    pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS}legacy/build/pdf.worker.min.mjs`;
    const pdf = await openPdf(pdfjs, url, paper.pdf_asset.bytes, signal, fail);
    const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
    signal.throwIfAborted();

    const button = (label, text, step) => {
      const node = element('button', '', text);
      node.type = 'button';
      node.setAttribute('aria-label', label);
      node.addEventListener('click', () => { zoom += step; layout(); });
      return node;
    };
    let zoom = ZOOMS.indexOf(1);
    const zoomOut = button('Zoom out', '−', -1);
    const zoomIn = button('Zoom in', '+', 1);
    const zoomText = element('output');
    const position = element('span', 'pdf-viewer__position');
    const toolbar = element('div', 'pdf-viewer__toolbar', zoomOut, zoomText, zoomIn, position, link('Open PDF', url));

    const scroller = element('div', 'pdf-viewer__pages');
    scroller.tabIndex = 0;
    scroller.setAttribute('role', 'region');
    scroller.setAttribute('aria-label', `${paper.title} PDF`);
    const pages = Array.from({ length: pdf.numPages }, (_, index) => {
      const node = element('div', 'pdf-viewer__page');
      node.setAttribute('role', 'group');
      node.setAttribute('aria-label', `Page ${index + 1}`);
      return { node, number: index + 1, width: first.width, height: first.height, visible: false };
    });
    scroller.append(...pages.map((page) => page.node));
    pane.replaceChildren(toolbar, scroller);

    const setSize = (page) => {
      page.node.style.width = `${page.width * scale}px`;
      page.node.style.height = `${page.height * scale}px`;
    };

    const clear = (page) => {
      page.drawing?.abort();
      page.drawing = undefined;
      page.node.replaceChildren();
    };

    // The old drawing stays, stretched, until the new one is ready.
    const draw = async (page) => {
      page.drawing?.abort();
      const drawing = page.drawing = new AbortController();
      const stopped = () => drawing.signal.aborted || signal.aborted;
      try {
        const source = await pdf.getPage(page.number);
        if (stopped()) return;
        const natural = source.getViewport({ scale: 1 });
        Object.assign(page, { width: natural.width, height: natural.height });
        setSize(page);

        const viewport = source.getViewport({ scale });
        const density = Math.min(devicePixelRatio, Math.sqrt(MAX_PIXELS / (viewport.width * viewport.height)));
        const canvas = element('canvas');
        canvas.width = Math.floor(viewport.width * density);
        canvas.height = Math.floor(viewport.height * density);
        const rendering = source.render({ canvas, viewport, transform: [density, 0, 0, density, 0, 0] });
        drawing.signal.addEventListener('abort', () => rendering.cancel());
        await rendering.promise;
        if (stopped()) return;

        const text = element('div', 'pdf-viewer__text');
        text.style.setProperty('--total-scale-factor', scale);
        page.node.replaceChildren(canvas, text);
        const layer = new pdfjs.TextLayer({ textContentSource: source.streamTextContent(), container: text, viewport });
        drawing.signal.addEventListener('abort', () => layer.cancel());
        await layer.render();
      } catch (error) {
        if (!stopped()) fail(error);
      }
    };

    const showPosition = () => {
      const middle = scroller.scrollTop + scroller.clientHeight / 2;
      const current = pages.findLast((page) => page.node.offsetTop <= middle) ?? pages[0];
      position.textContent = `Page ${current.number} of ${pages.length}`;
    };

    let scale;
    const layout = () => {
      const { paddingLeft, paddingRight } = getComputedStyle(scroller);
      const width = scroller.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
      if (width <= 0) return;
      const place = scroller.scrollTop / scroller.scrollHeight;
      scale = (width / first.width) * ZOOMS[zoom];
      pages.forEach(setSize);
      scroller.scrollTop = place * scroller.scrollHeight;
      zoomText.textContent = `${ZOOMS[zoom] * 100}%`;
      zoomOut.disabled = zoom === 0;
      zoomIn.disabled = zoom === ZOOMS.length - 1;
      showPosition();
      for (const page of pages) if (page.visible) draw(page);
    };
    layout();
    pane.ariaBusy = 'false';

    const visibility = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        const page = pages.find(({ node }) => node === target);
        page.visible = isIntersecting;
        if (isIntersecting) draw(page);
        else clear(page);
      }
    }, { root: scroller, rootMargin: '50% 0px' });
    for (const { node } of pages) visibility.observe(node);

    let timer;
    let { clientWidth } = scroller;
    const resize = new ResizeObserver(() => {
      if (scroller.clientWidth === clientWidth) return;
      clientWidth = scroller.clientWidth;
      clearTimeout(timer);
      timer = setTimeout(layout, 100);
    });
    resize.observe(scroller);

    scroller.addEventListener('scroll', showPosition, { passive: true });
    signal.addEventListener('abort', () => {
      visibility.disconnect();
      resize.disconnect();
      clearTimeout(timer);
    });
  } catch (error) {
    fail(error);
  }
}

// Shows the selected publication, or else the first one with a stored PDF. PDFs on other sites are links,
// because publishers don't let other pages load them.
export function mount(container, { data, selected }) {
  const info = element('aside', 'pdf-viewer__details');
  info.setAttribute('aria-label', 'Publication information');
  const pane = element('section', 'pdf-viewer__pane');
  pane.setAttribute('aria-label', 'Publication PDF');

  let shown;
  let loading;
  const show = () => {
    const papers = data
      .filter(({ format }) => format === FORMAT)
      .flatMap(({ url, records }) => records.map((paper) => ({ paper, url })));
    const choice = papers.find(({ paper }) => paper.id === selected) ?? papers.find(({ paper }) => paper.pdf_asset) ?? papers[0];
    const key = JSON.stringify(choice);
    if (loading && key === shown) return;
    shown = key;
    loading?.abort();
    loading = new AbortController();

    if (!choice) {
      info.replaceChildren();
      pane.replaceChildren(message('No publications found.'));
      return;
    }
    const { paper, url } = choice;
    const pdf = webUrl(paper.pdf_asset?.path, url);
    info.replaceChildren(...details(paper, pdf));
    info.scrollTop = 0;
    pane.ariaBusy = String(Boolean(pdf));
    if (pdf) showPdf(pane, pdf, paper, loading.signal);
    else pane.replaceChildren(message('This paper isn’t stored in the db. Open it from one of its links.'));
  };

  show();
  container.replaceChildren(element('div', 'pdf-viewer', element('div', 'pdf-viewer__layout', info, pane)));
  return {
    update(changes) {
      if ('data' in changes) data = changes.data;
      if ('selected' in changes) selected = changes.selected;
      show();
    },
  };
}
