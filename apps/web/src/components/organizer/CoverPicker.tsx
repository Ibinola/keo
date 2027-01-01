'use client';
import { useId, useRef, useState } from 'react';
import { Check, ChevronDown, ImagePlus, RotateCcw } from 'lucide-react';
import {
  chosenCover,
  covers,
  coverUrl,
  photoLimit,
  suggestCover,
  validCover,
  type Cover,
} from '../../lib/covers';
import type { DraftInput } from '../../lib/draft';
import { CoverArt } from './CoverArt';

async function crop(file: File) {
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    file.size > 12 * 1024 * 1024
  )
    throw Error();
  const src = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const w = img.naturalWidth,
      h = img.naturalHeight;
    if (!w || !h || w * h > 50000000) throw Error();
    const cw = Math.min(w, (h * 380) / 155),
      ch = (cw * 155) / 380;
    const canvas = document.createElement('canvas');
    for (const width of [912, 760, 608, 456, 380, 304]) {
      canvas.width = width;
      canvas.height = Math.round((width * 155) / 380);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, canvas.height);
      ctx.drawImage(img, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, width, canvas.height);
      for (const quality of [0.86, 0.72, 0.56, 0.42]) {
        const photo = canvas.toDataURL('image/jpeg', quality);
        if (photo.length <= photoLimit && validCover(photo)) return photo;
      }
    }
    throw Error();
  } finally {
    URL.revokeObjectURL(src);
  }
}

export function CoverPicker({
  input,
  practice = false,
  update,
}: {
  input: DraftInput;
  practice?: boolean;
  update: (patch: Partial<DraftInput>) => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(false),
    [open, setOpen] = useState(false);
  const options = useId();
  const ref = useRef<HTMLInputElement>(null);
  const selected = chosenCover(input),
    suggested =
      practice && input.occasion === 'Medical support' ? 'general' : suggestCover(input.occasion);
  const match = practice
    ? input.occasion === 'Group gift'
      ? 'general'
      : suggested === 'general'
        ? null
        : suggested
    : suggested;
  const photo = selected.startsWith('data:');
  function choose(key?: string) {
    setError(false);
    update({ cover: key });
  }
  async function upload(file: File) {
    setBusy(true);
    setError(false);
    try {
      const result = await crop(file);
      if (ref.current) choose(result);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset className="k-covers" disabled={busy}>
      <legend>Collection cover</legend>
      <CoverArt data={input} />
      <div className="k-cover-note">
        <span role="status">
          {busy
            ? 'Preparing photo…'
            : photo
              ? 'Your photo'
              : (practice ? '' : input.cover ? 'Your choice · ' : 'Suggested · ') +
                covers[selected as Cover]}
        </span>
        {practice && match && match !== selected && (
          <button type="button" onClick={() => choose(match)}>
            Use the {covers[match]} picture
          </button>
        )}
        {!practice && input.cover && (
          <button type="button" onClick={() => choose()}>
            <RotateCcw size={15} aria-hidden />
            Use suggestion
          </button>
        )}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={options}
          onClick={() => setOpen((o) => !o)}
        >
          {practice ? 'Choose another picture' : 'Change cover'}
          <ChevronDown size={16} aria-hidden />
        </button>
      </div>
      <input
        hidden
        type="file"
        ref={ref}
        accept="image/jpeg,image/png,image/webp"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void upload(file);
        }}
      />
      <div id={options} hidden={!open}>
        <button className="k-upload" type="button" onClick={() => ref.current?.click()}>
          <ImagePlus size={19} aria-hidden />
          {photo ? 'Replace photo' : 'Upload a photo'}
        </button>
        {error && (
          <p role="alert">
            We couldn’t use that photo. Try a smaller JPEG, PNG or WebP under 12 MB.
          </p>
        )}
        <p className="k-small k-muted">
          Anyone with the collection link can see the cover. Only share a photo you have permission
          to use.
        </p>
        <div className="k-cover-grid">
          {(Object.keys(covers) as Cover[])
            .filter((key) => practice || key !== 'quiet')
            .map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={selected === key}
                onClick={() => choose(key)}
              >
                <span style={{ backgroundImage: 'url(' + coverUrl(key) + ')' }}>
                  {selected === key && <Check size={21} aria-hidden />}
                </span>
                {covers[key]}
                {key === match && <span className="k-sr-only"> (suggested)</span>}
              </button>
            ))}
        </div>
      </div>
    </fieldset>
  );
}
