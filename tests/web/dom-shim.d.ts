/**
 * web/src/view.ts names CanvasRenderingContext2D in its painter types, but the
 * root tsconfig has no DOM lib. An empty stand-in keeps `tsc --noEmit` happy;
 * the web tsconfig uses the real one.
 */
interface CanvasRenderingContext2D {}
