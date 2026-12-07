// cytoscape-dagre ships no type declarations (cytoscape itself bundles
// index.d.ts). This is the single typed boundary for the extension: it is an
// Ext registered via cytoscape.use(), and its layout options are declared
// where the layout preset is built (graph.ts).
declare module 'cytoscape-dagre' {
  import type cytoscape from 'cytoscape';

  const ext: cytoscape.Ext;
  // The real cytoscape-dagre module has a default export — this declaration
  // must mirror it, so the named-exports-only rule cannot apply here.
  // eslint-disable-next-line import-x/no-default-export
  export default ext;
}
