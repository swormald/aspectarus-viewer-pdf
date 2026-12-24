# Aspectarus PDF viewer

Shows one `aspectarus.publications.v1` record: its citation, links and PDF.

```js
import { renderPublication } from './src/viewer.js'; // and include src/style.css

renderPublication(container, { paper, assetsBase, detailsContainer });
```

- `paper`: the record.
- `assetsBase`: the URL of the db's snapshot. `pdf_asset.path` is relative to it.
- `detailsContainer`: receives the citation and links. The PDF fills `container`.

A PDF stored in the db opens in the viewer. PDFs on publisher sites are shown as links,
because those sites don't let other pages load them.

[Demo](https://swormald.github.io/aspectarus-viewer-pdf/)
