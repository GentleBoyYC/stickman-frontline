import { buildCarvedTitleCanvas, type CarvedTitleLayout } from '../src/render/carvedTitle';
import { renderPoster } from './posterRenderer';

const landCanvas = document.getElementById('canvas-landscape') as HTMLCanvasElement;
const portCanvas = document.getElementById('canvas-portrait') as HTMLCanvasElement;

renderPoster(landCanvas, 'landscape');
renderPoster(portCanvas, 'portrait');

function downloadCanvas(canvas: HTMLCanvasElement, filename: string): void {
  const link = document.createElement('a');
  link.download = filename;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export function renderStandaloneLogo(layout: CarvedTitleLayout, fireBounce = false): HTMLCanvasElement {
  return buildCarvedTitleCanvas({
    layout,
    width: layout === 'stacked' ? 1020 : 1840,
    height: layout === 'stacked' ? 360 : 224,
    fireBounce,
    seed: layout === 'stacked' ? 191822 : 191811,
  });
}

(window as unknown as { __EXPORT_LOGO__?: (layout: CarvedTitleLayout, fireBounce?: boolean) => string }).__EXPORT_LOGO__ = (
  layout: CarvedTitleLayout,
  fireBounce = false
) => renderStandaloneLogo(layout, fireBounce).toDataURL('image/png');

document.getElementById('btn-export-landscape')?.addEventListener('click', () => {
  downloadCanvas(landCanvas, 'stickman-world-war-cover-1920x1080.png');
});

document.getElementById('btn-export-portrait')?.addEventListener('click', () => {
  downloadCanvas(portCanvas, 'stickman-world-war-poster-1080x1920.png');
});

document.getElementById('btn-export-logo-single')?.addEventListener('click', () => {
  downloadCanvas(renderStandaloneLogo('single', false), 'stickman-world-war-logo-single.png');
});

document.getElementById('btn-export-logo-stacked')?.addEventListener('click', () => {
  downloadCanvas(renderStandaloneLogo('stacked', false), 'stickman-world-war-logo-stacked.png');
});
