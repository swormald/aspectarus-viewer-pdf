# Aspectarus PDF viewer

Shows one `aspectarus.publications.v1` record: its citation, links and PDF.
[Open in Aspectarus](https://swormald.github.io/aspectarus/?repo=https%3A%2F%2Fgithub.com%2Fswormald%2Faspectarus-viewer-pdf)

It shows the selected record. With none selected, it shows the first one that has a stored PDF.
PDFs stored in the db open in the viewer. PDFs on publisher sites are shown as links, because those
sites don't let other pages load them.

- `manifest.json`: names the viewer and the format it accepts.
- `viewer/viewer.js`: the viewer, an ES module that exports `mount(container, { data, selected })`.

There is no build step. To see a change, open the repo in Aspectarus: [Try it locally](https://github.com/swormald/aspectarus#try-it-locally).

PDF pages are drawn by [PDF.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), loaded from jsDelivr.

## License

[GPL-3.0](LICENSE). A repo that copies this code must use the same license. Third-party material keeps its own license, as listed above.
