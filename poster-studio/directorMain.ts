import { renderDirectorArt } from './directorRenderer';

const landCanvas = document.getElementById('canvas-dir-land') as HTMLCanvasElement;
const portCanvas = document.getElementById('canvas-dir-port') as HTMLCanvasElement;

renderDirectorArt(landCanvas, 'landscape');
renderDirectorArt(portCanvas, 'portrait');

function download(canvas: HTMLCanvasElement, filename: string): void {
  const a = document.createElement('a');
  a.download = filename;
  a.href = canvas.toDataURL('image/png');
  a.click();
}

document.getElementById('btn-export-land')?.addEventListener('click', () => {
  download(landCanvas, 'stickman-world-war-director-poster-1920x1080.png');
});
document.getElementById('btn-export-port')?.addEventListener('click', () => {
  download(portCanvas, 'stickman-world-war-director-cover-1080x1920.png');
});
