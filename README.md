# Aspectarus PDF viewer

Renders one publication record in the main viewer. The host supplies the paper and a map of organization records by UUID. The viewer opens a readable PDF or embeddable website when the paper opens. A separate `detailsContainer` receives the citation, study details, and source links while the main container displays the full-size preview.

Import `renderPublication` from `src/viewer.js` and include `src/style.css`. The viewer accepts the `aspectarus.ot-papers.v1` publication format.

[Standalone viewer demo](https://swormald.github.io/aspectarus-viewer-pdf/)
