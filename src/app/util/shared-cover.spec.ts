import { flyCoverIn, noteCoverSource } from './shared-cover';

describe('shared cover transition (design #8)', () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  let box: HTMLElement;
  const loaded = (img: HTMLImageElement) => new Promise(r => { if (img.complete && img.naturalWidth) r(null); else img.onload = () => r(null); });
  beforeEach(() => { box = document.createElement('div'); document.body.appendChild(box); });
  afterEach(() => { box.remove(); document.querySelectorAll('body > img[aria-hidden]').forEach(g => g.remove()); });

  function row(src: string): HTMLElement {
    box.insertAdjacentHTML('beforeend', `<div class="bl-row"><button class="bl-row-main"><app-thumb><img src="${src}#pic123" width="52" height="52"></app-thumb><span class="bl-name">Arcs</span></button><button class="bl-add">+</button></div>`);
    return box.lastElementChild as HTMLElement;
  }
  function panel(src: string): HTMLElement {
    const p = document.createElement('div');
    p.innerHTML = `<app-thumb data-cover-target><img src="${src}" width="112" height="112"></app-thumb>`;
    box.appendChild(p);
    return p;
  }

  it('does nothing without a recent tap on a row', () => {
    expect(flyCoverIn(panel(png + '#pic123'), 300)).toBeNull();
  });

  it('flies the tapped row cover to the pop-up, for the same game only', async () => {
    const r = row(png); await loaded(r.querySelector('img')!);
    noteCoverSource({ target: r.querySelector('.bl-name') } as unknown as Event);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const flight = flyCoverIn(panel(png + '#pic123'), 300);
    if (reduce) { expect(flight).toBeNull(); return; }
    expect(flight).not.toBeNull();
    expect(document.querySelectorAll('body > img[aria-hidden]').length).toBe(1);
    flight!.stop();
    expect(document.querySelectorAll('body > img[aria-hidden]').length).toBe(0);

    noteCoverSource({ target: r.querySelector('.bl-name') } as unknown as Event);
    expect(flyCoverIn(panel(png + '#pic999'), 300)).toBeNull(); // another game's cover
  });

  it('ignores taps on the List button', async () => {
    const r = row(png); await loaded(r.querySelector('img')!);
    noteCoverSource({ target: r.querySelector('.bl-add') } as unknown as Event);
    expect(flyCoverIn(panel(png + '#pic123'), 300)).toBeNull();
  });
});
