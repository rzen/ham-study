import { useRef } from 'preact/hooks';
import type { Figure } from '../lib/types';

/** Line drawing shown with the question; tap to enlarge. */
export function FigureView({ figure }: { figure: Figure }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const src = figure.src;
  const alt = `Figure ${figure.id}`;
  return (
    <figure class="mt-4">
      <button type="button" class="figure-button" onClick={() => dialog.current?.showModal()} aria-label={`Enlarge ${alt}`}>
        <img src={src} alt={alt} />
      </button>
      <figcaption class="callsign mt-1 text-center">{alt} · tap to enlarge</figcaption>
      <dialog ref={dialog} class="figure-dialog" aria-label={alt} onClick={() => dialog.current?.close()}>
        <img src={src} alt={alt} />
        <button type="button" class="btn mt-3 w-full">Close</button>
      </dialog>
    </figure>
  );
}
