function element(document, tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function resourceUrl(value, base) {
  if (!value || !URL.canParse(value, base)) return;
  const { protocol, href } = new URL(value, base);
  return protocol === 'https:' || protocol === 'http:' ? href : undefined;
}

function sourceLink(document, label, href) {
  const link = element(document, 'a', label);
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

async function mountPdf(container, url, title) {
  const document = container.ownerDocument;
  const status = element(document, 'p', 'Loading PDF…', 'publication-detail__status');
  status.setAttribute('role', 'status');
  container.replaceChildren(status);
  try {
    const response = await fetch(url, { credentials: 'omit' });
    if (!response.ok) throw new Error('PDF request failed.');
    const bytes = await response.blob();
    if (!/^%PDF-/.test(await bytes.slice(0, 5).text())) throw new Error('Expected PDF bytes.');
    if (!container.isConnected) return;
    const blobUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const frame = element(document, 'iframe', null, 'publication-detail__frame');
    frame.title = title + ' PDF';
    document.defaultView.addEventListener('pagehide', () => URL.revokeObjectURL(blobUrl), { once: true });
    frame.src = blobUrl;
    container.replaceChildren(frame);
  } catch {
    status.textContent = 'The PDF could not be shown here. Use the PDF link instead.';
  }
}

// Shows one aspectarus.publications.v1 record. A PDF stored in the db opens in container. PDFs on other
// sites are links, because publishers don't let other pages load them. assetsBase is the db's snapshot URL.
export function renderPublication(container, { paper, assetsBase, detailsContainer }) {
  const document = container.ownerDocument;
  const detail = element(document, 'article', null, 'publication-detail');
  detail.append(
    element(document, 'h1', paper.title),
    element(document, 'p', [paper.journal, paper.year].filter(Boolean).join(' · ')),
    element(document, 'p', paper.author_citation),
  );

  const links = element(document, 'ul', null, 'publication-detail__links');
  const addLink = (label, href) => {
    if (!href) return;
    const row = element(document, 'li');
    row.append(sourceLink(document, label, href));
    links.append(row);
  };
  const pdf = resourceUrl(paper.pdf_asset?.path, assetsBase);
  addLink('Publication record', resourceUrl(paper.record_url));
  addLink(`PDF · ${paper.pdf_asset?.license}`, pdf);
  for (const { url, kind, access } of paper.sources) {
    const href = resourceUrl(url);
    if (href && kind === 'pdf' && access === 'external') addLink(`PDF · ${new URL(href).hostname.replace(/^www\./, '')}`, href);
  }
  detail.append(links);

  detailsContainer.replaceChildren(detail);
  if (pdf) mountPdf(container, pdf, paper.title);
  else container.replaceChildren(element(document, 'p', 'This paper isn’t stored in the db. Open it from one of its links.', 'publication-detail__status'));
}
